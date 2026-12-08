import {
    bmi,
    bmiSeries,
    bumpTmKg,
    dotsScore,
    downsampleLttb,
    dueMeasurements,
    epley1rm,
    evaluateThreshold,
    KCAL_TO_J,
    kgToLb,
    lbToKg,
    linearSlope,
    looksLikeSqlite,
    navyBodyFat,
    parseHealthConnectSqliteTables,
    parseImportText,
    parseMetricId,
    pctChange,
    parseSampleCsv,
    phaseOverlapsRange,
    planLift,
    platesPerSide,
    roundLoadKg,
    toSi,
    trainingMax,
    waistToHeight,
    weekKindFromCycleWeek,
} from '../src/core/index';
import { parseHealthConnectJson } from '../src/core/health/health-connect';

const EPSILON = 1e-9;
const EPSILON_LOOSE = 1e-6;
const TEN_LB_IN_KG = 4.5359237;
const BODY_MASS_LB = 180;
const WAIST_IN = 32;
const STONE_TEST_LB = 80;
const TRAINING_MAX_INPUT_LB = 200;
const EXPECTED_TRAINING_MAX_LB = 180;
const EPLEY_WEIGHT = 100;
const EPLEY_REPS = 5;
const EPLEY_REP_DIVISOR = 30;
const WEEK_531 = 3;
const WEEK_DELOAD = 4;
const WEEK_5S_WRAP = 5;
const EXPECTED_MAIN_SETS = 3;
const EXPECTED_MAIN_WEIGHT_LB = 115;
const EXPECTED_BBB_SETS = 5;
const MAIN_REPS = 5;
const BENCH_TM_INPUT_LB = 100;
const BENCH_TM_BUMPED_LB = 105;
const SQUAT_TM_INPUT_LB = 200;
const SQUAT_TM_BUMPED_LB = 210;
const PLATES_TEST_TOTAL_LB = 100;
const PLATES_TEST_BAR_LB = 20;
const PLATE_25_LB = 25;
const PLATE_20_LB = 20;
const PLATE_15_LB = 15;
const PLATE_10_LB = 10;
const PLATE_5_LB = 5;
const PLATE_2_5_LB = 2.5;
const PLATE_1_25_LB = 1.25;
const PLATE_DENOMINATIONS = [
    PLATE_25_LB,
    PLATE_20_LB,
    PLATE_15_LB,
    PLATE_10_LB,
    PLATE_5_LB,
    PLATE_2_5_LB,
    PLATE_1_25_LB,
];
const EXPECTED_PLATES = [PLATE_25_LB, PLATE_15_LB];
const ROUND_LOAD_INPUT_KG = 101;
const EXPECTED_ROUNDED_LOAD_KG = 100;
const INCH_TO_M = 0.0254;
const NAVY_HEIGHT_IN = 70;
const NAVY_NECK_IN = 16;
const EXPECTED_NAVY_PCT = 5.025;
const NAVY_PCT_TOLERANCE = 0.05;
const BMI_WEIGHT_KG = 81;
const BMI_HEIGHT_M = 1.8;
const EXPECTED_BMI = 25;
const BMI_TOLERANCE = 0.01;
const WAIST_M = 0.8;
const DOTS_TOTAL_LB = 700;
const DOTS_BODYWEIGHT_LB = 100;
const DOWNSAMPLE_MIN_LENGTH = 9;
const DOWNSAMPLE_TARGET = 10;
const LAST_POINT_T = 99;
const THRESHOLD_VALUE = 75;
const THRESHOLD_ABOVE = 80;
const EXPECTED_HC_WEIGHT_KG = 82.5;
const SAMPLE_YEAR = 2026;
const UUID_BYTE_0 = 0x02;
const UUID_BYTE_1 = 0xae;
const UUID_BYTE_2 = 0xb4;
const UUID_BYTE_3 = 0xaf;
const EXPECTED_WEIGHT_KG = 86.18247985839844;
const EXPECTED_STEP_COUNT = 12;
const EXPECTED_SLEEP_SECONDS = 3_600;
const EXPECTED_HR_BPM = 90;
const SPEED_KMH = 36;

function assert(cond: unknown, msg: string): asserts cond {
    if (!cond) throw new Error(`FAIL: ${msg}`);
    console.log(`ok: ${msg}`);
}

assert(Math.abs(lbToKg(10) - TEN_LB_IN_KG) < EPSILON, '10 lb to kg');
assert(Math.abs(kgToLb(lbToKg(BODY_MASS_LB)) - BODY_MASS_LB) < EPSILON, 'lb round-trip');
assert(toSi('body_mass', BODY_MASS_LB, 'lb') != null, 'toSi lb mass');
assert(Math.abs((toSi('body_mass', BODY_MASS_LB, 'lb') ?? 0) - lbToKg(BODY_MASS_LB)) < EPSILON, '180 lb → kg');
assert(toSi('waist', WAIST_IN, 'in') != null, 'toSi inch length');
assert(toSi('body_mass', STONE_TEST_LB, 'stone') == null, 'unknown unit rejected');

assert(Math.abs(trainingMax(TRAINING_MAX_INPUT_LB) - EXPECTED_TRAINING_MAX_LB) < EPSILON, 'TM is 90%');
assert(Math.abs(epley1rm(EPLEY_WEIGHT, 1) - EPLEY_WEIGHT) < EPSILON, 'epley single');
assert(
    Math.abs(epley1rm(EPLEY_WEIGHT, EPLEY_REPS) - EPLEY_WEIGHT * (1 + EPLEY_REPS / EPLEY_REP_DIVISOR)) < EPSILON,
    'epley 5 reps',
);
assert(weekKindFromCycleWeek(1) === '5s', 'week 1 is 5s');
assert(weekKindFromCycleWeek(WEEK_531) === '531', 'week 3 is 531');
assert(weekKindFromCycleWeek(WEEK_DELOAD) === 'deload', 'week 4 deload');
assert(weekKindFromCycleWeek(WEEK_5S_WRAP) === '5s', 'week 5 wraps');

{
    const tmKg = lbToKg(BODY_MASS_LB);
    const sets = planLift({ lift: 'bench', tmKg, week: '5s', template: 'bbb', display: 'lb', includeWarmup: false });
    const mains = sets.filter((s) => s.slot === 'main');
    assert(mains.length === EXPECTED_MAIN_SETS, '3 main sets');
    assert(Math.abs(kgToLb(mains[0]!.weightKg) - EXPECTED_MAIN_WEIGHT_LB) < EPSILON_LOOSE, '65% of 180 → 115 lb');
    assert(mains[2]!.amrap === true, 'top set AMRAP');
    const bbb = sets.filter((s) => s.slot === 'bbb');
    assert(bbb.length === EXPECTED_BBB_SETS && bbb[0]!.reps === 10, 'BBB 5×10');
    const deload = planLift({
        lift: 'bench',
        tmKg,
        week: 'deload',
        template: 'bbb',
        display: 'lb',
        includeWarmup: false,
    });
    assert(
        deload.every((s) => s.slot === 'main'),
        'deload has no assistance',
    );
}

{
    const sets = planLift({
        lift: 'squat',
        tmKg: 200,
        week: '5s',
        template: '5s-pro',
        display: 'kg',
        includeWarmup: false,
    });
    const mains = sets.filter((s) => s.slot === 'main');
    assert(
        mains.every((s) => s.reps === MAIN_REPS && s.amrap === false),
        '5s PRO mains are 5s no AMRAP',
    );
}

assert(
    Math.abs(kgToLb(bumpTmKg(lbToKg(BENCH_TM_INPUT_LB), 'bench')) - BENCH_TM_BUMPED_LB) < EPSILON_LOOSE,
    'upper TM +5 lb',
);
assert(
    Math.abs(kgToLb(bumpTmKg(lbToKg(SQUAT_TM_INPUT_LB), 'squat')) - SQUAT_TM_BUMPED_LB) < EPSILON_LOOSE,
    'lower TM +10 lb',
);

assert(
    JSON.stringify(platesPerSide(PLATES_TEST_TOTAL_LB, PLATES_TEST_BAR_LB, PLATE_DENOMINATIONS)) ===
        JSON.stringify(EXPECTED_PLATES),
    'plates 100kg',
);
assert(roundLoadKg(ROUND_LOAD_INPUT_KG, 'kg') === EXPECTED_ROUNDED_LOAD_KG, 'round 101 kg to 2.5');

{
    const pct = navyBodyFat({
        sex: 'male',
        heightM: NAVY_HEIGHT_IN * INCH_TO_M,
        neckM: NAVY_NECK_IN * INCH_TO_M,
        waistM: WAIST_IN * INCH_TO_M,
    });
    assert(pct != null && Math.abs(pct - EXPECTED_NAVY_PCT) < NAVY_PCT_TOLERANCE, `navy male ~5% (got ${pct})`);
}
assert(
    bmi(BMI_WEIGHT_KG, BMI_HEIGHT_M) != null &&
        Math.abs((bmi(BMI_WEIGHT_KG, BMI_HEIGHT_M) ?? 0) - EXPECTED_BMI) < BMI_TOLERANCE,
    'BMI 25',
);
assert(waistToHeight(WAIST_M, BMI_HEIGHT_M) === WAIST_M / BMI_HEIGHT_M, 'WHtR');
{
    const score = dotsScore(DOTS_TOTAL_LB, DOTS_BODYWEIGHT_LB, 'male');
    assert(score != null && score > 0 && Number.isFinite(score), 'DOTS finite');
}

{
    const pts = Array.from({ length: 100 }, (_, i) => ({ t: i, v: Math.sin(i / 10) }));
    const down = downsampleLttb(pts, 10);
    assert(down.length >= DOWNSAMPLE_MIN_LENGTH && down.length <= DOWNSAMPLE_TARGET, 'LTTB length');
    assert(down[0]!.t === 0 && down[down.length - 1]!.t === LAST_POINT_T, 'LTTB keeps ends');
    assert(
        down.every((p, i) => i === 0 || p.t !== down[i - 1]!.t),
        'LTTB no adjacent duplicate t',
    );
}

assert(evaluateThreshold(THRESHOLD_ABOVE, 'gt', THRESHOLD_VALUE) === true, 'threshold gt');
assert(evaluateThreshold(THRESHOLD_VALUE, 'gt', THRESHOLD_VALUE) === false, 'threshold gt equal');
assert(
    phaseOverlapsRange(
        '2026-01-01',
        '2026-02-01',
        Date.parse('2026-01-15T00:00:00Z'),
        Date.parse('2026-01-20T00:00:00Z'),
    ),
    'phase overlap',
);
assert(
    !phaseOverlapsRange('2026-03-01', null, Date.parse('2026-01-01T00:00:00Z'), Date.parse('2026-02-01T00:00:00Z')),
    'phase no overlap',
);

{
    const csv = parseSampleCsv(
        'metric,timestamp,value,unit\nweight,2026-01-01T08:00:00Z,180,lb\nwaist,2026-01-01,32,in\nbogus,2026-01-01,1,x\n',
    );
    assert(csv.format === 'csv', 'csv format');
    assert(csv.samples.length === 2, 'csv two samples');
    assert(csv.skipped.length === 1 && csv.skipped[0]!.reason === 'unknown metric', 'csv skip unknown');
    assert(csv.samples[0]!.metric === 'body_mass', 'weight alias');
}

{
    const hc = parseHealthConnectJson([
        {
            recordType: 'WeightRecord',
            startTime: '2026-01-02T08:00:00Z',
            weight: { inKilograms: 82.5 },
            id: 'w1',
        },
        { recordType: 'StepsRecord', startTime: '2026-01-02T00:00:00Z', count: 8_000 },
        { recordType: 'UnknownRecord', startTime: '2026-01-02T00:00:00Z' },
    ]);
    assert(hc.format === 'health-connect', 'hc format');
    assert(hc.samples.length === 2, 'hc two samples');
    assert(hc.samples[0]!.valueSi === EXPECTED_HC_WEIGHT_KG && hc.samples[0]!.originId === 'w1', 'hc weight');
    assert(
        hc.skipped.some((s) => s.reason === 'unknown record type'),
        'hc skip unknown',
    );
}

{
    const parsed = parseImportText('metric,timestamp,value,unit\nsteps,2026-01-03T00:00:00Z,1000,count\n');
    assert(parsed.format === 'csv' && parsed.samples[0]!.metric === 'steps', 'detect csv');
}

{
    const due = dueMeasurements({}, Date.UTC(SAMPLE_YEAR, 0, 1), 'male');
    assert(
        due.some((d) => d.metric === 'neck' && d.stale),
        'neck due when missing',
    );
    const hip = due.find((d) => d.metric === 'hip');
    assert(hip != null && !hip.formulaIds.includes('navy-bf'), 'male navy skips hip; WHR still wants it');
}

{
    const magic = new TextEncoder().encode('SQLite format 3\0');
    assert(looksLikeSqlite(magic), 'sqlite magic');
    assert(!looksLikeSqlite(new TextEncoder().encode('{"a":1}')), 'json is not sqlite');
    const uuid = new Uint8Array([UUID_BYTE_0, UUID_BYTE_1, UUID_BYTE_2, UUID_BYTE_3]);
    const mapped = parseHealthConnectSqliteTables({
        weight_record_table: [{ uuid, time: 1_779_756_532_953, weight: 86_182.47985839844 }],
        steps_record_table: [{ uuid: 'step-1', start_time: 1_000, count: 12 }],
        sleep_session_record_table: [{ uuid: 'sleep-1', start_time: 0, end_time: 3_600_000 }],
        total_calories_burned_record_table: [{ uuid: 'kcal-1', start_time: 2_000, energy: 1_000 }],
        heart_rate_record_series_table: [
            { epoch_millis: 60_000, beats_per_minute: 80 },
            { epoch_millis: 60_500, beats_per_minute: 100 },
            { epoch_millis: 120_000, beats_per_minute: 90 },
        ],
    });
    assert(mapped.format === 'health-connect-db', 'sqlite format tag');
    const weight = mapped.samples.find((s) => s.metric === 'body_mass');
    assert(weight != null && Math.abs(weight.valueSi - EXPECTED_WEIGHT_KG) < EPSILON, 'weight grams → kg');
    assert(weight!.originId === '02aeb4af', 'uuid origin is hex');
    const again = parseHealthConnectSqliteTables({
        weight_record_table: [{ uuid, time: 1_779_756_532_953, weight: 86_500 }],
    });
    assert(again.samples[0]!.originId === weight!.originId, 're-export keeps origin for upsert');
    assert(mapped.samples.find((s) => s.metric === 'steps')?.valueSi === EXPECTED_STEP_COUNT, 'steps');
    assert(mapped.samples.find((s) => s.metric === 'sleep')?.valueSi === EXPECTED_SLEEP_SECONDS, 'sleep seconds');
    const energy = mapped.samples.find((s) => s.metric === 'energy_total');
    assert(energy != null && Math.abs(energy.valueSi - KCAL_TO_J) < EPSILON_LOOSE, '1000 cal → 1 kcal SI');
    const hr = mapped.samples.filter((s) => s.metric === 'heart_rate').sort((a, b) => a.t - b.t);
    assert(hr.length === 2, 'HR downsampled to minutes');
    assert(
        hr[0]!.valueSi === EXPECTED_HR_BPM && hr[0]!.originId === 'hr-minute:60000',
        'HR minute average + stable key',
    );
}

assert(
    toSi('speed', SPEED_KMH, 'km/h') != null && Math.abs((toSi('speed', SPEED_KMH, 'km/h') ?? 0) - 10) < EPSILON,
    'km/h to m/s',
);
assert(parseMetricId('energy') === 'energy_total', 'energy alias is total');
assert(parseMetricId('kcal') === 'energy_total', 'kcal alias is total');

{
    const pts = [
        { t: 0, v: 10 },
        { t: 10, v: 20 },
    ];
    assert((linearSlope(pts) ?? 0) > 0, 'positive slope');
    assert(Math.abs((pctChange(pts) ?? 0) - 1) < EPSILON, 'pct change +100%');
    const bmiPts = bmiSeries(
        [{ t: Date.parse('2026-01-01T00:00:00Z'), v: 81 }],
        [{ t: Date.parse('2026-01-01T12:00:00Z'), v: 1.8 }],
    );
    assert(bmiPts.length === 1 && Math.abs(bmiPts[0]!.v - EXPECTED_BMI) < BMI_TOLERANCE, 'bmi series join by day');
}

console.log('\nAll src/core smoke tests passed.');
