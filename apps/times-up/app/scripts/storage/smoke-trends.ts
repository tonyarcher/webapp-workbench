// E3 smoke: trends parsing of the server aggregate payload.
import { assert } from '../smoke-assert';
import { parseTrends } from '../../src/services/storage/trends';

const FIRST_COUNT = 100;
const SECOND_COUNT = 25;

const parsed = parseTrends({
    from: '2026-12-02',
    to: '2026-12-08',
    rows: [
        { feature: 'tab_opened', count: FIRST_COUNT },
        { feature: 'made_up_feature', count: 50 },
        { feature: 'body_loaded', count: 'many' },
        { feature: 'board_opened', count: SECOND_COUNT },
    ],
});
assert(parsed !== null, 'a well-formed trends payload parses');
assert(parsed.from === '2026-12-02' && parsed.to === '2026-12-08', 'the window parses');
assert(parsed.rows.length === 2, 'unknown features and bad counts are dropped');
assert(parsed.rows[0]?.feature === 'tab_opened' && parsed.rows[0]?.count === FIRST_COUNT, 'first row keeps its count');
assert(
    parsed.rows[1]?.feature === 'board_opened' && parsed.rows[1]?.count === SECOND_COUNT,
    'second row keeps its count',
);
assert(parseTrends(null) === null, 'a null payload is rejected');
assert(parseTrends({ rows: 'nope' }) === null, 'a malformed rows field is rejected');

console.log('ok: usage trends parsing');
