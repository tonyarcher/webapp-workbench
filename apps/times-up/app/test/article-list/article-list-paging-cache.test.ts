import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { invalidateArticles, queryClient } from '../../src/packages/data/query';
import {
    fetchFolderPage,
    fetchOneFeed,
    type FeedFetchContext,
} from '../../src/web-components/article-list/loading/paging/article-list-paging-single';
import type { Article, Feed } from '../../src/packages/core/types';

const SECONDS_PER_HOUR = 3600;
const MILLIS_PER_SECOND = 1000;
const ONE_PER_FEED = 1;
const WIDER_PER_FEED = 5;
const FOLDER_PAGE_SIZE = 20;

const feed: Feed = {
    id: 'feed-1',
    title: 'Feed one',
    url: 'https://example.com/rss',
    folderIds: ['folder-1'],
    unread: 1,
    addedAt: 1,
};

const article: Article = {
    id: 'article-1',
    feedId: feed.id,
    guid: 'g1',
    title: 'A story',
    link: 'https://example.com/a1',
    summary: 'summary',
    published: 1,
    fetchedAt: 1,
    read: 0,
    starred: false,
    popularity: 0,
    hot: 0,
};

function pageResponse(items: Article[], nextCursor?: string): Response {
    return new Response(JSON.stringify({ items, ...(nextCursor ? { nextCursor } : {}) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

function context(cursors: Map<string, string | undefined>): FeedFetchContext {
    return {
        cursors,
        unreadOnly: false,
        hideRead: false,
        sort: 'newest',
        gen: 1,
        currentGen: () => 1,
    };
}

describe('article page query cache', () => {
    const originalFetch = globalThis.fetch;
    let calls: string[] = [];

    beforeEach(() => {
        queryClient.clear();
        calls = [];
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + SECONDS_PER_HOUR,
            }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            calls.push(url);
            return pageResponse([article], url.includes('cursor=next') ? undefined : 'next');
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        queryClient.clear();
    });

    it('reuses one feed probe for the same feed, sort, limit and cursor', async () => {
        await fetchOneFeed(feed, ONE_PER_FEED, context(new Map()), new Map(), new Map());
        await fetchOneFeed(feed, ONE_PER_FEED, context(new Map()), new Map(), new Map());
        expect(calls.length).to.equal(1);
    });

    it('keys a feed probe by its limit so a wider window fetches once more', async () => {
        await fetchOneFeed(feed, ONE_PER_FEED, context(new Map()), new Map(), new Map());
        await fetchOneFeed(feed, WIDER_PER_FEED, context(new Map()), new Map(), new Map());
        expect(calls.length).to.equal(2);
    });

    it('keys a feed probe by its cursor so the next page still fetches', async () => {
        const cursors = new Map<string, string | undefined>();
        const pages = new Map<string, Article[]>();
        const hasMore = new Map<string, boolean>();
        await fetchOneFeed(feed, ONE_PER_FEED, context(cursors), pages, hasMore);
        await fetchOneFeed(feed, ONE_PER_FEED, context(cursors), pages, hasMore);
        expect(calls.length).to.equal(2);
        expect(calls[1]).to.contain('cursor=next');
    });

    it('reuses a folder page and refetches it after invalidation', async () => {
        const cursors = new Map<string, string | undefined>();
        await fetchFolderPage('folder:folder-1', cursors, false, false, 'newest', FOLDER_PAGE_SIZE, []);
        await fetchFolderPage('folder:folder-1', cursors, false, false, 'newest', FOLDER_PAGE_SIZE, []);
        expect(calls.length).to.equal(1);
        await invalidateArticles();
        await fetchFolderPage('folder:folder-1', cursors, false, false, 'newest', FOLDER_PAGE_SIZE, []);
        expect(calls.length).to.equal(2);
    });
});
