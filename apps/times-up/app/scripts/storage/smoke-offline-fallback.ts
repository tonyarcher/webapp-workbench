// Offline library fallback (H1): local search and list paging over the
// IndexedDB library when the network page load fails.
import 'fake-indexeddb/auto';
import { putFeed, putFolder, setArticleRead } from '../../src/db/db';
import { getAllArticles } from '../../src/db/db-query';
import { ingestFeed } from '../../src/services/syncing/sync';
import { searchLocalLibrary } from '../../src/services/storage/offline-search';
import { loadLocalFallback } from '../../src/web-components/article-list/loading/article-list-offline';
import type { LoadingHost } from '../../src/web-components/article-list/loading/article-list-loading';
import type { Feed, ParsedFeed } from '../../src/packages/core/types';
import { assert, resetDb } from '../db/db-smoke-helpers';

const MARKED_READ_COUNT = 84;
const READ_MARK_STEP = 3;
const LIBRARY_ARTICLE_COUNT = 250;
const THREE_PAGE_ITEM_COUNT = 300;
const TWO_PAGE_ITEM_COUNT = 200;
const FIRST_PAGE_ITEM_COUNT = 100;
const FEED_B_TIME_OFFSET_MS = 500_000;
const FEED_B_ITEM_COUNT = 50;
const FEED_A_ITEM_COUNT = 250;
const ITEM_PUBLISH_SPACING_MS = 1000;
const BUDGETTERM_INTERVAL = 5;

function makeFeed(id: string, title: string, folderIds: string[]): Feed {
    return { id, title, url: `https://${id}.example/rss`, folderIds, unread: 0, addedAt: Date.now() };
}

function parsedItems(prefix: string, count: number, publishedBase: number): ParsedFeed {
    return {
        title: prefix,
        items: Array.from({ length: count }, (_, i) => ({
            guid: `${prefix}-${i}`,
            title: i % BUDGETTERM_INTERVAL === 0 ? `Budgetterm story ${i}` : `Plain story ${i}`,
            link: `https://example.com/${prefix}/${i}`,
            published: publishedBase - i * ITEM_PUBLISH_SPACING_MS,
        })),
    };
}

function fakeHost(overrides: Record<string, unknown>): LoadingHost {
    return {
        view: { kind: 'all' },
        items: [],
        loadError: null,
        loadState: { gen: 0, phase: 'idle' },
        cursors: new Map(),
        feedHasMore: new Map(),
        hasMoreSingle: true,
        cursor: -1,
        feedWindowOffset: 0,
        lastFeedSetKey: '',
        lastAutoMark: 0,
        selectedIds: [],
        selectAnchor: -1,
        hideRead: false,
        unreadOnly: false,
        priorityOnly: false,
        priorityHidden: 0,
        sort: 'newest',
        pageSize: 100,
        listView: 'detailed',
        cols: 1,
        mutedHidden: 0,
        virtualizer: undefined,
        scrollElRef: { value: null },
        library: {},
        resumeApplied: false,
        resumeArticleId: null,
        deepLinkArticleId: null,
        deepLinkArticle: null,
        ...overrides,
    } as unknown as LoadingHost;
}

try {
    await resetDb();
    await putFolder({ id: 'folder-1', title: 'Tech', sortOrder: 0, createdAt: Date.now() });
    const feedA = makeFeed('feed-off-a', 'Feed A', ['folder-1']);
    const feedB = makeFeed('feed-off-b', 'Feed B', []);
    await putFeed(feedA);
    await putFeed(feedB);
    const base = Date.now();
    await ingestFeed(feedA, parsedItems('a', FEED_A_ITEM_COUNT, base), feedA, false);
    await ingestFeed(feedB, parsedItems('b', FEED_B_ITEM_COUNT, base - FEED_B_TIME_OFFSET_MS), feedB, false);

    const hits = await searchLocalLibrary('budgetterm');
    assert(hits.length === 60, 'offline search finds library matches without network');
    assert(
        hits.every((a) => a.title.includes('Budgetterm')),
        'offline search only returns matches',
    );

    const allHost = fakeHost({});
    assert(await loadLocalFallback(allHost), 'all-view fallback loads a first page');
    assert(allHost.items.length === FIRST_PAGE_ITEM_COUNT, 'all-view fallback page size honored');
    assert(allHost.hasMoreSingle, 'all-view fallback reports more pages');
    assert(await loadLocalFallback(allHost), 'all-view fallback loads a second page');
    assert(allHost.items.length === TWO_PAGE_ITEM_COUNT, 'all-view fallback pages append by offset');
    assert(await loadLocalFallback(allHost), 'all-view fallback loads the final page');
    assert(allHost.items.length === THREE_PAGE_ITEM_COUNT, 'all-view fallback covers the whole library');
    assert(!allHost.hasMoreSingle, 'all-view fallback ends at library end');

    const folderHost = fakeHost({ view: { kind: 'folder', id: 'folder-1' } });
    assert(await loadLocalFallback(folderHost), 'folder fallback loads');
    assert(
        folderHost.items.every((a) => a.feedId === 'feed-off-a'),
        'folder fallback only includes folder feeds',
    );

    for (let i = 0; i < LIBRARY_ARTICLE_COUNT; i += READ_MARK_STEP) {
        await setArticleRead(`feed-off-a:a-${i}`, 1);
    }
    const unreadHost = fakeHost({ unreadOnly: true, pageSize: 1000 });
    assert(await loadLocalFallback(unreadHost), 'unread-only fallback loads');
    assert(
        unreadHost.items.every((a) => a.read === 0),
        'unread-only fallback excludes read articles',
    );
    assert(unreadHost.items.length > 0, 'unread-only fallback returns unread items');
    const markedRead = (await getAllArticles()).filter((a) => a.read !== 0).length;
    assert(markedRead === MARKED_READ_COUNT, 'smoke setup actually marked library articles read');

    const searchHost = fakeHost({ view: { kind: 'search', q: 'budgetterm' }, pageSize: 100 });
    assert(await loadLocalFallback(searchHost), 'search fallback loads');
    assert(searchHost.items.length === 60, 'search fallback returns library matches');
    assert(!searchHost.hasMoreSingle, 'search fallback ends at match end');
    // Worker background payload drain: only new articles are stored.
    const { drainBackgroundUnread } = await import('../../src/services/syncing/background-sync');
    const bgStores = new Map<string, Map<string, Response>>();
    const bgCache = {
        put: async (req: RequestInfo | URL, res: Response) => {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
            bgStores.get('times-up-bg-sync')?.set(key, res);
        },
        match: async (req: RequestInfo | URL) => {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
            return bgStores.get('times-up-bg-sync')?.get(key);
        },
        delete: async (req: RequestInfo | URL) => {
            const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
            return bgStores.get('times-up-bg-sync')?.delete(key) ?? false;
        },
    };
    bgStores.set('times-up-bg-sync', new Map());
    const priorCaches = (globalThis as Record<string, unknown>)['caches'];
    (globalThis as Record<string, unknown>)['caches'] = { open: async () => bgCache };
    const priorLocation = (globalThis as Record<string, unknown>)['location'];
    (globalThis as Record<string, unknown>)['location'] = { origin: 'https://thinkpad.lan' };
    try {
        const payload = {
            items: [
                {
                    id: 'feed-off-a:a-0',
                    feedId: 'feed-off-a',
                    guid: 'a-0',
                    title: 'Existing story',
                    published: base,
                    fetchedAt: base,
                    read: 0,
                    starred: false,
                    popularity: 1,
                    hot: 1,
                },
                {
                    id: 'feed-off-a:bg-new',
                    feedId: 'feed-off-a',
                    guid: 'bg-new',
                    title: 'Background new story',
                    published: base,
                    fetchedAt: base,
                    read: 0,
                    starred: false,
                    popularity: 1,
                    hot: 1,
                    summary: 'from worker',
                },
            ],
        };
        await bgCache.put(
            new URL('bg-unread.json', 'https://thinkpad.lan/').href,
            new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } }),
        );
        const added = await drainBackgroundUnread();
        assert(added === 1, 'background drain stores only new articles');
        const stored = await searchLocalLibrary('Background new');
        assert(
            stored.some((a) => a.id === 'feed-off-a:bg-new'),
            'drained article is searchable offline',
        );
        assert((await drainBackgroundUnread()) === 0, 'second drain finds no payload');
    } finally {
        if (priorCaches === undefined) delete (globalThis as Record<string, unknown>)['caches'];
        else (globalThis as Record<string, unknown>)['caches'] = priorCaches;
        if (priorLocation === undefined) delete (globalThis as Record<string, unknown>)['location'];
        else (globalThis as Record<string, unknown>)['location'] = priorLocation;
    }
} finally {
    await resetDb();
}
