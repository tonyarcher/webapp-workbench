// Pagination smoke: list caps, rotating feed windows, per-feed share limits.
import { capItems, feedWindow, MAX_LIST_ITEMS, perFeedLimit } from '../../src/services/pagination';
import type { Feed } from '../../src/packages/core/types';
import { assert } from '../smoke-assert';

const THREE_FEEDS = 3;
const LARGE_PAGE_SIZE = 50;
const PER_FEED_LIMIT = 4;
const FEED_COUNT = 5;
const PAGE_SIZE = 20;
const MANY_FEEDS_COUNT = 200;
const FEED_COUNT_EQUAL_PAGE = 50;
const CEIL_PER_FEED_LIMIT = 17;
const FEW_FEED_COUNT = 3;
const FEED_SET_SIZE = 7;
const SMALL_WINDOW_SIZE = 3;
const MAX_WINDOW_OFFSET = 6;
const OFFSET_STEP = 3;
const WINDOW_SIZE = 4;
const WINDOW_OFFSET = 12;
const EIGHT_FEED_OFFSET = 8;
const FEED_WINDOW_OFFSET = 4;
const FEED_WINDOW_LIMIT = 4;
const FITS_WINDOW_SIZE = 5;
const LARGE_OFFSET = 7;
const SMALL_FEED_COUNT = 3;
const SMALL_LIST_SIZE = 3;
const PAGE_SIZE_CAP = 20;
const OVER_CAP_EXTRA_ITEMS = 5;

// ---- pagination helpers: capItems / feedWindow ----
const overCap = Array.from({ length: MAX_LIST_ITEMS + OVER_CAP_EXTRA_ITEMS }, (_, i) => i);
assert(capItems(overCap).length === MAX_LIST_ITEMS, 'capItems caps a list at MAX_LIST_ITEMS');
assert(
    capItems(overCap).every((v, i) => v === i),
    'capItems keeps the head of the list (drops the least-relevant tail)',
);
assert(capItems([1, 2, SMALL_LIST_SIZE]).length === SMALL_LIST_SIZE, 'capItems passes through lists under the cap');
assert(capItems(overCap, PAGE_SIZE_CAP).length === PAGE_SIZE_CAP, 'capItems honors an explicit page-size cap');
assert(
    capItems([1, 2, SMALL_LIST_SIZE], PAGE_SIZE_CAP).length === SMALL_LIST_SIZE,
    'capItems does not pad when under the page-size cap',
);
assert(capItems(overCap, 0).length === 0, 'capItems with max 0 returns empty');
assert(capItems(overCap, -1).length === 0, 'capItems with negative max returns empty');

const makeFeed = (id: string): Feed => ({
    id,
    title: id,
    url: `https://${id}.example/rss`,
    folderIds: [],
    unread: 0,
    addedAt: 0,
});
const manyFeeds = Array.from({ length: 10 }, (_, i) => makeFeed(`f${i}`));
const smallFeeds = manyFeeds.slice(0, SMALL_FEED_COUNT);

assert(
    feedWindow(smallFeeds, 0, FITS_WINDOW_SIZE) === smallFeeds,
    'feedWindow returns feeds unchanged when the set fits the size',
);
assert(
    feedWindow(smallFeeds, LARGE_OFFSET, FITS_WINDOW_SIZE) === smallFeeds,
    'feedWindow ignores offset when the set fits the size',
);
assert(
    feedWindow(manyFeeds, 0, FEED_WINDOW_LIMIT)
        .map((f) => f.id)
        .join(',') === 'f0,f1,f2,f3',
    'feedWindow starts at the offset and returns size feeds',
);
assert(
    feedWindow(manyFeeds, FEED_WINDOW_OFFSET, WINDOW_SIZE)
        .map((f) => f.id)
        .join(',') === 'f4,f5,f6,f7',
    'feedWindow advances the window with the offset',
);
assert(
    feedWindow(manyFeeds, EIGHT_FEED_OFFSET, WINDOW_SIZE)
        .map((f) => f.id)
        .join(',') === 'f8,f9,f0,f1',
    'feedWindow wraps around the end of the list',
);
assert(
    feedWindow(manyFeeds, WINDOW_OFFSET, WINDOW_SIZE)
        .map((f) => f.id)
        .join(',') === 'f2,f3,f4,f5',
    'feedWindow rotates by offset modulo the feed count',
);
const sevenFeeds = Array.from({ length: 7 }, (_, i) => makeFeed(`n${i}`));
const visitedFeeds = new Set<string>();
for (const off of [0, OFFSET_STEP, MAX_WINDOW_OFFSET]) {
    for (const f of feedWindow(sevenFeeds, off, SMALL_WINDOW_SIZE)) visitedFeeds.add(f.id);
}
assert(
    visitedFeeds.size === FEED_SET_SIZE,
    'rotating offsets across the window visit every feed at least once over ceil(n/size) pages',
);
assert(feedWindow(manyFeeds, 0, PAGE_SIZE).length === 10, 'feedWindow never returns more feeds than exist');

// ---- per-feed share backfill limit ----
assert(perFeedLimit(LARGE_PAGE_SIZE, 1) === LARGE_PAGE_SIZE, 'perFeedLimit one feed fills the page');
assert(
    perFeedLimit(LARGE_PAGE_SIZE, FEW_FEED_COUNT) === CEIL_PER_FEED_LIMIT,
    'perFeedLimit few feeds share the page (ceil)',
);
assert(perFeedLimit(LARGE_PAGE_SIZE, FEED_COUNT_EQUAL_PAGE) === 1, 'perFeedLimit one-from-each when feeds == pageSize');
assert(
    perFeedLimit(LARGE_PAGE_SIZE, MANY_FEEDS_COUNT) === 1,
    'perFeedLimit never more than one when feeds exceed pageSize',
);
assert(perFeedLimit(PAGE_SIZE, FEED_COUNT) === PER_FEED_LIMIT, 'perFeedLimit splits 20 across 5 feeds');
assert(perFeedLimit(LARGE_PAGE_SIZE, 0) === 0, 'perFeedLimit zero feeds returns 0');
assert(perFeedLimit(0, THREE_FEEDS) === 0, 'perFeedLimit zero pageSize returns 0');
