// Performance budgets (H2): deterministic count-based guards, no wall-clock.
// Virtualizer contract, list caps, and chunked ingest yields on a
// known-slow fixture (5,000 items) so regressions fail by counts/shape.
import { CARD_ROW_HEIGHT, virtualizerOptionsFor } from '../src/web-components/article-list/article-list-helpers';
import { capItems, perFeedLimit, MAX_LIST_ITEMS } from '../src/services/pagination';
import { buildItemsAndBumps, INGEST_YIELD_EVERY } from '../src/services/sync';
import type { Feed, ParsedFeed } from '../src/types';
import { assert } from './smoke-assert';

const bigItems = Array.from({ length: 5000 }, (_, i) => ({
    id: `id-${i}`,
}));
const baseHost = {
    items: bigItems,
    listView: 'detailed' as const,
    cols: 1,
    scrollElRef: { value: null },
    requestUpdate: () => {},
};

const detailed = virtualizerOptionsFor(baseHost);
assert(detailed.count === 5000, 'detailed virtualizer counts every loaded item');
assert(detailed.overscan <= 8, 'overscan stays within the frame budget');
assert(detailed.estimateSize() === 82, 'detailed estimate matches the row budget');
assert(detailed.getItemKey(7) === 'id-7', 'row keys are the stable article ids');
assert(detailed.getItemKey(7) === detailed.getItemKey(7), 'row keys are deterministic');

const headline = virtualizerOptionsFor({ ...baseHost, listView: 'headline' as const });
assert(headline.estimateSize() === 46, 'headline estimate matches the row budget');

const cards = virtualizerOptionsFor({ ...baseHost, listView: 'cards' as const, cols: 4 });
assert(cards.count === 1250, 'cards virtualizer counts rows, not articles');
assert(cards.estimateSize() === CARD_ROW_HEIGHT, 'card estimate matches the row budget');

assert(capItems(bigItems).length === MAX_LIST_ITEMS, 'list cap bounds a 5000-item library');
assert(perFeedLimit(50, 200) === 1, 'per-feed limit spreads one page across many feeds');
assert(perFeedLimit(50, 10) === 5, 'per-feed limit tops up from fewer feeds');

// Chunked ingest: 250 items yield exactly twice at the chunk boundary.
const parsed: ParsedFeed = {
    title: 'Budget feed',
    items: Array.from({ length: 250 }, (_, i) => ({
        guid: `g${i}`,
        title: `Story ${i}`,
        link: `https://example.com/story-${i}`,
        published: 1_700_000_000_000 - i * 1000,
    })),
};
let yields = 0;
const built = await buildItemsAndBumps(
    parsed,
    { id: 'feed-budget' } as unknown as Feed,
    new Map(),
    new Map(),
    0,
    1_700_000_000_000,
    async () => {
        yields++;
    },
);
assert(built.items.length === 250, 'chunked build keeps every item');
assert(yields === Math.floor((250 - 1) / INGEST_YIELD_EVERY), 'chunked build yields at the ingest chunk boundary');
assert(built.items[249]?.title === 'Story 249', 'chunked build preserves order');
