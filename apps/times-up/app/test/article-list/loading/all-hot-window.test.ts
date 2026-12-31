import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    loadSinglePageAction,
    type PageHost,
} from '../../../src/web-components/article-list/loading/paging/article-list-paging-actions';
import { canLoadMore } from '../../../src/web-components/article-list/loading/article-list-loading';
import { queryClient } from '../../../src/packages/data/query';
import { articlesApi } from '../../../src/services/api';
import type { Article } from '../../../src/packages/core/types';
const BASE_TIME = 1_700_000_000_000;
const HOT_BASE = 100;
const PAGE_SIZE = 20;
const FEED_COUNT = 30;
function article(id: string, hot: number): Article {
    return {
        id,
        feedId: 'feed-1',
        guid: id,
        title: `Title ${id}`,
        published: BASE_TIME + hot,
        fetchedAt: 1_700_000_000_000,
        read: 0,
        starred: false,
        popularity: 1,
        hot,
        link: 'https://example.com',
        author: 'Author',
        summary: '',
        content: undefined,
        normLink: 'example.com',
    };
}
describe('All/hot instant window', () => {
    beforeEach(() => queryClient.clear());
    afterEach(() => queryClient.clear());
    it('fills one bounded page with a single aggregate request', async () => {
        const original = articlesApi.page;
        const calls: Array<{ scope?: string; limit?: number; sort?: string }> = [];
        const page = Array.from({ length: PAGE_SIZE }, (_, index) => article(`a${index}`, HOT_BASE - index));
        articlesApi.page = ((params: { scope?: string; limit?: number; sort?: string }) => {
            calls.push(params);
            return Promise.resolve({ items: page, nextCursor: 'cursor-1' });
        }) as typeof articlesApi.page;
        const host: PageHost = {
            view: { kind: 'all' },
            sort: 'hot',
            unreadOnly: true,
            hideRead: false,
            pageSize: PAGE_SIZE,
            items: [],
            gen: 1,
            searchScope: '',
            hasMoreSingle: false,
            cursors: new Map(),
            feedHasMore: new Map(),
            feedWindowOffset: 0,
            mutedHidden: 0,
            priorityOnly: false,
            library: {
                data: {
                    feeds: Array.from({ length: FEED_COUNT }, (_, index) => ({
                        id: `feed-${index}`,
                        url: `https://example.com/${index}.xml`,
                        title: `Feed ${index}`,
                        unread: 1,
                        folderIds: [],
                        addedAt: 1,
                    })),
                },
            },
        };
        try {
            await loadSinglePageAction(host, 1);
        } finally {
            articlesApi.page = original;
        }
        expect(calls.length).to.equal(1);
        expect(calls[0]?.scope).to.equal(undefined);
        expect(calls[0]?.limit).to.equal(PAGE_SIZE);
        expect(host.items.length).to.equal(PAGE_SIZE);
        expect(host.hasMoreSingle).to.equal(true);
        expect(host.cursors.get('all')).to.equal('cursor-1');
        host.items = [];
        host.hasMoreSingle = false;
        expect(canLoadMore(host as never)).to.equal(false);
        host.hasMoreSingle = true;
        expect(canLoadMore(host as never)).to.equal(true);
    });
});
