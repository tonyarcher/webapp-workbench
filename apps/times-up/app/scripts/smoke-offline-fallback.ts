// Offline corpus fallback (H1): local search and list paging over the
// IndexedDB corpus when the network page load fails.
import 'fake-indexeddb/auto';
import { putFeed, putFolder, setArticleRead } from '../src/db/db';
import { getAllArticles } from '../src/db/db-query';
import { ingestFeed } from '../src/services/sync';
import { searchLocalCorpus } from '../src/services/offline-search';
import { loadLocalFallback } from '../src/web-components/article-list/article-list-offline';
import type { LoadingHost } from '../src/web-components/article-list/article-list-loading';
import type { Feed, ParsedFeed } from '../src/types';
import { assert, resetDb } from './db-smoke-helpers';

function makeFeed(id: string, title: string, folderIds: string[]): Feed {
    return { id, title, url: `https://${id}.example/rss`, folderIds, unread: 0, addedAt: Date.now() };
}

function parsedItems(prefix: string, count: number, publishedBase: number): ParsedFeed {
    return {
        title: prefix,
        items: Array.from({ length: count }, (_, i) => ({
            guid: `${prefix}-${i}`,
            title: i % 5 === 0 ? `Budgetterm story ${i}` : `Plain story ${i}`,
            link: `https://example.com/${prefix}/${i}`,
            published: publishedBase - i * 1000,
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
    await ingestFeed(feedA, parsedItems('a', 250, base), feedA, false);
    await ingestFeed(feedB, parsedItems('b', 50, base - 500_000), feedB, false);

    const hits = await searchLocalCorpus('budgetterm');
    assert(hits.length === 60, 'offline search finds corpus matches without network');
    assert(
        hits.every((a) => a.title.includes('Budgetterm')),
        'offline search only returns matches',
    );

    const allHost = fakeHost({});
    assert(await loadLocalFallback(allHost), 'all-view fallback loads a first page');
    assert(allHost.items.length === 100, 'all-view fallback page size honored');
    assert(allHost.hasMoreSingle, 'all-view fallback reports more pages');
    assert(await loadLocalFallback(allHost), 'all-view fallback loads a second page');
    assert(allHost.items.length === 200, 'all-view fallback pages append by offset');
    assert(await loadLocalFallback(allHost), 'all-view fallback loads the final page');
    assert(allHost.items.length === 300, 'all-view fallback covers the whole corpus');
    assert(!allHost.hasMoreSingle, 'all-view fallback ends at corpus end');

    const folderHost = fakeHost({ view: { kind: 'folder', id: 'folder-1' } });
    assert(await loadLocalFallback(folderHost), 'folder fallback loads');
    assert(
        folderHost.items.every((a) => a.feedId === 'feed-off-a'),
        'folder fallback only includes folder feeds',
    );

    for (let i = 0; i < 250; i += 3) {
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
    assert(markedRead === 84, 'smoke setup actually marked corpus articles read');

    const searchHost = fakeHost({ view: { kind: 'search', q: 'budgetterm' }, pageSize: 100 });
    assert(await loadLocalFallback(searchHost), 'search fallback loads');
    assert(searchHost.items.length === 60, 'search fallback returns corpus matches');
    assert(!searchHost.hasMoreSingle, 'search fallback ends at match end');
} finally {
    await resetDb();
}
