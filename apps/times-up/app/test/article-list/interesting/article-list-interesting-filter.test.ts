import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import { queryClient } from '../../../src/packages/data/query';
import { loadInterestingBatchAction } from '../../../src/web-components/article-list/interesting/article-list-interesting';
import {
    saveInterestingStrictness,
    saveInterestingUnreadOnly,
    saveWordMap,
} from '../../../src/services/interests/interesting-settings';
import type { Article } from '../../../src/packages/core/types';

const SECONDS_PER_HOUR = 3600;
const MILLIS_PER_SECOND = 1000;

function article(id: string, read: 0 | 1): Article {
    return {
        id,
        feedId: 'feed-1',
        guid: id,
        title: `Rust story ${id}`,
        link: `https://example.com/${id}`,
        summary: 'summary',
        published: read === 0 ? 2 : 1,
        fetchedAt: 1,
        read,
        starred: false,
        popularity: 0,
        hot: 0,
    };
}

function interestingHost(hideRead: boolean) {
    return {
        view: { kind: 'interesting' as const, id: 'f1' },
        items: [] as Article[],
        unreadOnly: false,
        hideRead,
        pageSize: 50,
        gen: 1,
        hasMoreSingle: true,
        cursors: new Map<string, string | undefined>(),
        mutedHidden: 0,
        sort: 'newest' as const,
        library: {
            data: {
                feeds: [],
                folders: [{ id: 'f1', title: 'Tech', createdAt: 0 }],
            },
        },
    };
}

function response(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('Interesting batch loading', () => {
    const originalFetch = globalThis.fetch;
    const unread = article('a1', 0);
    const read = article('a2', 1);
    let homeBodies: Array<Record<string, unknown>> = [];

    beforeEach(() => {
        queryClient.clear();
        homeBodies = [];
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + SECONDS_PER_HOUR,
            }),
        );
        saveWordMap({ rust: 4 });
        saveInterestingStrictness('f1', 0);
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            if (String(input).includes('/articles/home')) {
                homeBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
                return response({
                    generatedAt: 1,
                    sections: [{ folderId: 'f1', title: 'Tech', matched: 2, articles: [unread, read] }],
                });
            }
            return response({ items: [], nextCursor: null });
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        queryClient.clear();
    });

    it('keeps read rows when the list view unread filter is off, ignoring the section toggle', async () => {
        saveInterestingUnreadOnly(true);
        const host = interestingHost(false);
        await loadInterestingBatchAction(host as never, 1);
        expect(homeBodies.length).to.equal(1);
        expect(homeBodies[0]!['unreadOnly']).to.equal(false);
        expect(host.items.map((item) => item.id)).to.deep.equal(['a1', 'a2']);
    });

    it('hides read rows when the list view unread filter is on', async () => {
        saveInterestingUnreadOnly(false);
        const host = interestingHost(true);
        await loadInterestingBatchAction(host as never, 1);
        expect(host.items.map((item) => item.id)).to.deep.equal(['a1']);
    });

    it('caps every interesting view by the selected page size', async () => {
        saveInterestingUnreadOnly(true);
        const host = interestingHost(false);
        host.pageSize = 1;
        await loadInterestingBatchAction(host as never, 1);
        expect(host.items.map((item) => item.id)).to.deep.equal(['a1']);
    });
});
