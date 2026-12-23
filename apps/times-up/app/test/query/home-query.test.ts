import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    fetchHome,
    homeKey,
    invalidateArticles,
    queryClient,
    updateArticlesInCache,
} from '../../src/packages/data/query';
import type { Article } from '../../src/packages/core/types';

const SECONDS_PER_HOUR = 3600;
const MILLIS_PER_SECOND = 1000;

const article: Article = {
    id: 'a1',
    feedId: 'f1',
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

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('home aggregate query', () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;

    beforeEach(() => {
        queryClient.clear();
        calls = 0;
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + SECONDS_PER_HOUR,
            }),
        );
        globalThis.fetch = async () => {
            calls += 1;
            return json({ generatedAt: 1, sections: [] });
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        queryClient.clear();
    });

    it('reuses one request for the same aggregate body and keys by the model', async () => {
        const body = { mode: 'interesting' as const, perFolder: 1, wordMap: { climate: 2 }, strictness: 50 };
        await fetchHome(body);
        await fetchHome(body);
        expect(calls).to.equal(1);
        await fetchHome({ ...body, strictness: 20 });
        expect(calls).to.equal(2);
    });

    it('drops the aggregate with the article cache and patches rows in place', async () => {
        const body = { mode: 'today' as const, perFolder: 3 };
        await fetchHome(body);
        await invalidateArticles();
        await fetchHome(body);
        expect(calls).to.equal(2);

        queryClient.setQueryData(homeKey(body), {
            generatedAt: 1,
            sections: [{ folderId: 'f1', title: 'World', matched: 1, articles: [article] }],
        });
        updateArticlesInCache('a1', { read: 1 });
        const cached = queryClient.getQueryData(homeKey(body)) as {
            sections: Array<{ articles: Article[] }>;
        };
        expect(cached.sections[0]?.articles[0]?.read).to.equal(1);
    });
});
