// Performance budgets (H2): deterministic count-based guards, no wall-clock.
// Virtualizer contract, list caps, and chunked ingest yields on a
// known-slow fixture (5,000 items) so regressions fail by counts/shape.
import {
    CARD_ROW_HEIGHT,
    virtualizerOptionsFor,
} from '../../src/web-components/article-list/view/article-list-virtualizer';
import { capItems, perFeedLimit, MAX_LIST_ITEMS } from '../../src/services/pagination';
import { buildItemsAndBumps, INGEST_YIELD_EVERY } from '../../src/services/syncing/sync';
import type { Feed, ParsedFeed } from '../../src/packages/core/types';
import { assert } from '../smoke-assert';

const CHUNKED_BUILD_ITEM_COUNT = 250;
const FIXED_TIMESTAMP_MS = 1_700_000_000_000;
const ARTICLE_PUBLISH_SPACING_MS = 1000;
const FIXED_PUBLISHED_BASE_MS = 1_700_000_000_000;
const EXPECTED_PER_FEED_LIMIT_FEW_FEEDS = 5;
const PAGE_LIMIT = 50;
const ARTICLE_COUNT_MANY_FEEDS = 200;
const CARD_ROW_COUNT = 1250;
const COMPACT_HEADLINE_ROW_HEIGHT = 46;
const COMFORTABLE_HEADLINE_ROW_HEIGHT = 54;
const SAMPLE_ROW_INDEX = 7;
const COMPACT_DETAILED_ROW_HEIGHT = 82;
const COMFORTABLE_DETAILED_ROW_HEIGHT = 100;
const DETAILED_OVERSCAN_LIMIT = 8;
const SMALL_LIST_COUNT = 9;
const DETAILED_ROW_COUNT = 5000;

const bigItems = Array.from({ length: 5000 }, (_, i) => ({
    id: `id-${i}`,
}));
const baseHost = {
    items: bigItems,
    listView: 'detailed' as const,
    density: 'compact' as const,
    cols: 1,
    scrollElRef: { value: null },
    requestUpdate: () => {},
};

const detailed = virtualizerOptionsFor(baseHost);
assert(detailed.count === DETAILED_ROW_COUNT, 'detailed virtualizer counts every loaded item');
assert(detailed.overscan <= DETAILED_OVERSCAN_LIMIT, 'overscan stays within the frame budget');
assert(detailed.estimateSize() === COMPACT_DETAILED_ROW_HEIGHT, 'compact detailed estimate matches the row budget');
assert(detailed.getItemKey(SAMPLE_ROW_INDEX) === 'id-7', 'row keys are the stable article ids');
assert(detailed.getItemKey(SAMPLE_ROW_INDEX) === detailed.getItemKey(SAMPLE_ROW_INDEX), 'row keys are deterministic');

const comfortable = virtualizerOptionsFor({ ...baseHost, density: 'comfortable' as const });
assert(
    comfortable.estimateSize() === COMFORTABLE_DETAILED_ROW_HEIGHT,
    'comfortable detailed estimate accounts for the roomier rows',
);

const headline = virtualizerOptionsFor({ ...baseHost, listView: 'headline' as const });
assert(headline.estimateSize() === COMPACT_HEADLINE_ROW_HEIGHT, 'compact headline estimate matches the row budget');

const comfortableHeadline = virtualizerOptionsFor({
    ...baseHost,
    listView: 'headline' as const,
    density: 'comfortable' as const,
});
assert(
    comfortableHeadline.estimateSize() === COMFORTABLE_HEADLINE_ROW_HEIGHT,
    'comfortable headline estimate accounts for the roomier rows',
);

const cards = virtualizerOptionsFor({ ...baseHost, listView: 'cards' as const, cols: 4 });
assert(cards.count === CARD_ROW_COUNT, 'cards virtualizer counts rows, not articles');
assert(cards.estimateSize() === CARD_ROW_HEIGHT, 'card estimate matches the row budget');

const smallList = virtualizerOptionsFor({ ...baseHost, items: bigItems.slice(0, SMALL_LIST_COUNT) });
assert(smallList.overscan === smallList.count, 'a small loaded list mounts every row (newspaper model)');

assert(capItems(bigItems).length === MAX_LIST_ITEMS, 'list cap bounds a 5000-item library');
assert(perFeedLimit(PAGE_LIMIT, ARTICLE_COUNT_MANY_FEEDS) === 1, 'per-feed limit spreads one page across many feeds');
assert(perFeedLimit(PAGE_LIMIT, 10) === EXPECTED_PER_FEED_LIMIT_FEW_FEEDS, 'per-feed limit tops up from fewer feeds');

// Chunked ingest: 250 items yield exactly twice at the chunk boundary.
const parsed: ParsedFeed = {
    title: 'Budget feed',
    items: Array.from({ length: 250 }, (_, i) => ({
        guid: `g${i}`,
        title: `Story ${i}`,
        link: `https://example.com/story-${i}`,
        published: FIXED_PUBLISHED_BASE_MS - i * ARTICLE_PUBLISH_SPACING_MS,
    })),
};
let yields = 0;
const built = await buildItemsAndBumps(
    parsed,
    { id: 'feed-budget' } as unknown as Feed,
    new Map(),
    new Map(),
    0,
    FIXED_TIMESTAMP_MS,
    async () => {
        yields++;
    },
);
assert(built.items.length === CHUNKED_BUILD_ITEM_COUNT, 'chunked build keeps every item');
assert(
    yields === Math.floor((CHUNKED_BUILD_ITEM_COUNT - 1) / INGEST_YIELD_EVERY),
    'chunked build yields at the ingest chunk boundary',
);
assert(built.items[249]?.title === 'Story 249', 'chunked build preserves order');
