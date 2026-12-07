// R16/R26: report goldens, strict import parsing, and text-only rendering.
import { parseHTML } from 'linkedom';
import type { InterestImportReport } from '../../src/services/api/system/api-interests';
import {
    describeInterestImport,
    interestReportToText,
    parseInterestReport,
} from '../../src/services/interests/interest-report';
import { renderInterestReport } from '../../src/web-components/interests-settings/interest-report-view';
import { assert } from '../smoke-assert';

const report: InterestImportReport = {
    version: 1,
    generatedAt: 123,
    rows: [
        {
            kind: 'TOPIC',
            label: '<img src=x onerror=alert(1)>',
            key: 'energy',
            decision: 'accepted',
            reason: 'import',
            weight: 2,
            host: null,
            feedUrl: null,
            editedAt: 4,
            lastHitAt: 5,
        },
    ],
};

const text = interestReportToText(report);
assert(
    text ===
        'version\t1\n' +
            'generatedAt\t123\n' +
            'kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl\teditedAt\tlastHitAt\tskippedAt\tskipReason\n' +
            'TOPIC\t<img src=x onerror=alert(1)>\tenergy\taccepted\timport\t2\t\t\t4\t5\t\t\n',
    'text report matches the portable golden',
);
assert(
    JSON.stringify(parseInterestReport(JSON.stringify(report))) === JSON.stringify(report),
    'JSON report round-trips',
);
assert(JSON.stringify(parseInterestReport(text)) === JSON.stringify(report), 'text report round-trips');
assert(!('body' in report.rows[0]!), 'report rows carry no article body');

const escaped = { ...report, rows: [{ ...report.rows[0]!, label: 'C:\\\tNews\nNow' }] };
assert(
    JSON.stringify(parseInterestReport(interestReportToText(escaped))) === JSON.stringify(escaped),
    'backslashes and control characters survive text round-trip',
);
assert(
    parseInterestReport(JSON.stringify({ ...report, version: 2 })) === null,
    'future JSON report versions are rejected',
);
assert(
    parseInterestReport(text.replace('version\t1', 'version\t2')) === null,
    'future text report versions are rejected',
);
assert(parseInterestReport(text + 'broken\n') === null, 'malformed text rows are rejected');
assert(
    parseInterestReport(JSON.stringify({ ...report, rows: [report.rows[0], report.rows[0]] })) === null,
    'duplicate report rows are rejected',
);
assert(parseInterestReport('{') === null, 'malformed JSON is rejected');
assert(
    parseInterestReport(JSON.stringify({ ...report, rows: [{ ...report.rows[0]!, decision: 'pending' }] })) === null,
    'candidate decisions require a source row',
);
assert(
    parseInterestReport(text.replace('\t4\t5\t\t', '\t-1\t5\t\t')) === null,
    'negative feedback timestamps are rejected',
);
const legacyText = text
    .replace(
        'kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl\teditedAt\tlastHitAt\tskippedAt\tskipReason',
        'kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl',
    )
    .replace('\t4\t5\t\t', '');
assert(parseInterestReport(legacyText) !== null, 'legacy eight-column reports still import');
const candidate = {
    ...report.rows[0]!,
    kind: 'SOURCE',
    label: 'Candidate',
    key: 'candidate',
    decision: 'pending',
    reason: 'candidate',
    weight: 0,
    skippedAt: undefined,
};
assert(
    JSON.stringify(
        parseInterestReport(JSON.stringify({ version: 1, generatedAt: 1, rows: [candidate] }))?.rows[0]?.decision,
    ) === '"pending"',
    'pending source candidates survive JSON parsing',
);
assert(
    describeInterestImport({
        imported: 1,
        conflicts: [{ kind: 'TOPIC', key: 'energy', label: 'Local energy', reason: 'local edits' }],
    }).includes('Kept 1 local records unchanged: Local energy'),
    'conflict notes name the protected local record',
);

const { document } = parseHTML('<main></main>');
const table = renderInterestReport(document as unknown as Document, report);
assert(table.querySelector('img') === null, 'report labels never create markup');
assert(table.querySelector('a') === null, 'report feed URLs stay text');
assert(table.textContent?.includes(report.rows[0]!.label) === true, 'report values render as literal text');
assert(table.querySelectorAll('tbody tr').length === 1, 'report preview renders one row per decision');

console.log('ok: interest report parsing, goldens, and text-only rendering');
