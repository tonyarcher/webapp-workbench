import {
    acceptAllReviewKind,
    buildInterestImportPayload,
    filterReviewRows,
    parseInterestImport,
    setReviewDisposition,
} from '../../src/services/interests/interest-import-workbench';
import { assert } from '../smoke-assert';

const REVIEW_BATCH_LIMIT = 5_000;
const OVERRIDE_LABEL_MAX_LENGTH = 200;
const QUARANTINED_TOPIC_COUNT = 3;
const TOPIC_COUNT = 5;
const LONG_LABEL_LENGTH = 201;

const longLabel = 'x'.repeat(LONG_LABEL_LENGTH);
const review = parseInterestImport(
    ['  Ｇrid   storage ', 'Grid storage', 'https://example.com', '123', longLabel].join('\r\n'),
    'Reuters\nReuters\nß',
);

assert(review.topics.count === TOPIC_COUNT, 'file text counts non-empty lines');
assert(review.topics.unique === 1 && review.topics.duplicates === 1, 'normalized duplicates collapse');
assert(review.topics.quarantined === QUARANTINED_TOPIC_COUNT, 'URLs, digits, and long lines quarantine');
assert(review.sources.unique === 2 && review.sources.duplicates === 1, 'source duplicates collapse');
assert(review.rows.find((row) => row.label === 'ß')?.key === 'ss', 'casefold expands sharp s');

const grid = review.rows.find((row) => row.label === 'Grid storage');
const url = review.rows.find((row) => row.label === 'https://example.com');
assert(grid?.count === 2, 'duplicate count survives review');
assert(url?.reason === 'URLs are not follow labels.', 'quarantine reason survives review');

let selected = setReviewDisposition(review, grid!.id, 'skip');
selected = setReviewDisposition(selected, url!.id, 'accept');
selected = acceptAllReviewKind(selected, 'sources');
const payload = buildInterestImportPayload(selected);
assert(payload.topics === '', 'skipped and quarantined rows stay out of normal text');
assert(payload.sources === 'Reuters\nReuters\nß', 'accepted rows preserve duplicate weight and order');
assert(
    payload.overrides.length === 1 && payload.overrides[0]?.label === url!.label,
    'override is explicit and separate',
);
assert(
    filterReviewRows(selected, { text: 'reuters', kind: 'sources', disposition: 'accept' }).length === 1,
    'review filters combine text, kind, and disposition',
);
assert(
    filterReviewRows(selected, { text: 'no match', kind: 'all', disposition: 'all' }).length === 0,
    'review filters can produce an empty list',
);

const longOverride = buildInterestImportPayload(
    setReviewDisposition(review, review.rows.find((row) => row.label === longLabel)!.id, 'accept'),
);
assert(
    longOverride.overrides[0]?.label.length === OVERRIDE_LABEL_MAX_LENGTH,
    'override labels stay inside the import line bound',
);

const bounded = parseInterestImport(Array.from({ length: 5_001 }, (_, index) => `Topic ${index}`).join('\n'), '');
assert(bounded.rows.length === REVIEW_BATCH_LIMIT, 'review parsing keeps the server batch bound');
const collision = parseInterestImport('quarantine:0\nhttps://example.com', '');
assert(
    new Set(collision.rows.map((row) => row.id)).size === collision.rows.length,
    'valid and quarantined row ids never collide',
);

console.log('ok: interest import parsing, review decisions, filters, and payloads');
