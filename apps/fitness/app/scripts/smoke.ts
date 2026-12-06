import { formatSi, parseImportText, parseHealthConnectSqliteTables, planLift, lbToKg } from '../src/core/index.js';
import { rowObject, rowsFromExec } from '../src/services/sqlite-rows';
import { displaySeries, rollupPoints } from '../src/services/chart-data';
import { API_VERSION, API_VERSION_HEADER } from '../src/services/api.ts';

function assert(cond: boolean, msg: string): asserts cond {
    if (!cond) throw new Error(`FAIL: ${msg}`);
    console.log(`ok: ${msg}`);
}

const TEST_TM_LB = 100;
const EXPECTED_FSL_SETS = 5;
const ROW_TIME_MS = 1_000;
const ROW_WEIGHT_GRAMS = 80_000;
const ROW_COUNT_VALUE = 12;
const EXPECTED_WAIST_M = 0.8;
const EIGHT_HOURS_SEC = 28_800;
const EXPECTED_HOURS = 8;

assert(API_VERSION_HEADER === 'X-Api-Version' && API_VERSION === '1', 'api version header');

const csv = parseImportText('metric,timestamp,value,unit\nweight,2026-01-01T08:00:00Z,80,kg\n');
assert(csv.samples.length === 1, 'csv import one sample');
assert(csv.samples[0]!.metric === 'body_mass', 'weight maps to body_mass');

const hc = parseImportText(
    JSON.stringify({
        recordType: 'WeightRecord',
        startTime: '2026-01-02T08:00:00Z',
        weight: { inKilograms: 81 },
        id: 'w-smoke',
    }),
);
assert(hc.samples.length === 1 && hc.samples[0]!.originId === 'w-smoke', 'hc single record object');

const wrapped = parseImportText(
    JSON.stringify([
        { recordType: 'WeightRecord', startTime: '2026-01-02T08:00:00Z', weight: { inKilograms: 81 }, id: 'w-smoke' },
    ]),
);
assert(wrapped.samples.length === 1 && wrapped.samples[0]!.originId === 'w-smoke', 'hc array via parseImportText');

const sets = planLift({
    lift: 'press',
    tmKg: lbToKg(TEST_TM_LB),
    week: '531',
    template: 'fsl',
    display: 'lb',
    includeWarmup: true,
});
assert(
    sets.some((s) => s.slot === 'warmup'),
    'warmup present',
);
assert(sets.filter((s) => s.slot === 'fsl').length === EXPECTED_FSL_SETS, 'FSL 5 sets');

{
    const row = rowObject(['uuid', 'time', 'weight'], [new Uint8Array([1, 2]), ROW_TIME_MS, ROW_WEIGHT_GRAMS]);
    assert(row['time'] === ROW_TIME_MS && row['weight'] === ROW_WEIGHT_GRAMS, 'sqlite rowObject');
    const rows = rowsFromExec(() => [{ columns: ['count'], values: [[ROW_COUNT_VALUE]] }], 'steps_record_table');
    assert(rows.length === 1 && rows[0]!['count'] === ROW_COUNT_VALUE, 'sqlite rowsFromExec');
    const empty = rowsFromExec(() => {
        throw new Error('no such table');
    }, 'missing');
    assert(empty.length === 0, 'missing table yields no rows');
    const mapped = parseHealthConnectSqliteTables({});
    assert(
        mapped.skipped.some((s) => s.reason === 'no mapped records'),
        'empty db is explained',
    );
}

{
    const rows = [
        { metric: 'waist', day: '2026-01-01', minSi: 0.8, maxSi: 0.8, avgSi: 0.8, sumSi: 0.8, n: 1 },
        { metric: 'waist', day: '2026-01-02', minSi: 0.79, maxSi: 0.79, avgSi: 0.79, sumSi: 0.79, n: 1 },
    ];
    const pts = rollupPoints(rows, 'waist', 'avg');
    assert(pts.length === 2 && pts[0]!.v === EXPECTED_WAIST_M, 'rollup points');
    const shown = displaySeries('waist', pts, 'kg');
    assert(shown.ys.length === 2 && shown.fmt === 'cm', 'display series cm');
}

assert(formatSi('sleep', EIGHT_HOURS_SEC, 'kg').value === EXPECTED_HOURS, 'sleep seconds format as hours');

await import('./smoke-config.js');

console.log('\nAll fitness smoke tests passed.');
