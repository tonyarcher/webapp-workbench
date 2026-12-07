// Excerpt-on-scroll: one narrow request per article, cached, never a body read.
import { cachedArticleExcerpt, clearArticleExcerpts, loadArticleExcerpt } from '../../src/services/filters/excerpts';
import { assert } from '../smoke-assert';

const TOKEN_TTL_SECONDS = 900;
const MILLIS_PER_SECOND = 1000;

const shims = globalThis as Record<string, unknown>;
const realFetch = shims['fetch'];
const realWindow = shims['window'];
const calls: string[] = [];
shims['window'] = { dispatchEvent: () => false };
const store = shims['localStorage'] as { setItem: (k: string, v: string) => void } | undefined;
store?.setItem(
    'times-up.auth.tokens',
    JSON.stringify({
        access: 'test-access',
        refresh: 'r',
        exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + TOKEN_TTL_SECONDS,
    }),
);
shims['fetch'] = async (url: unknown) => {
    calls.push(String(url));
    const body = String(url).includes('a%3A2') ? { excerpt: null } : { excerpt: 'visible excerpt' };
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
};

try {
    clearArticleExcerpts();
    const first = await loadArticleExcerpt('a:1');
    assert(first === 'visible excerpt', 'a visible row loads its excerpt');
    assert(calls.length === 1, 'the excerpt is requested once');
    assert(calls[0]!.endsWith('/api/articles/a%3A1/excerpt'), 'excerpt reads use the excerpt route');
    assert(!calls[0]!.includes('/body'), 'excerpt reads never request the stored body');
    assert(cachedArticleExcerpt('a:1') === first, 'the loaded excerpt is cached for later paints');

    const second = await loadArticleExcerpt('a:1');
    assert(second === first && calls.length === 1, 'a second row paint reuses the cached excerpt');

    const empty = await loadArticleExcerpt('a:2');
    const emptyAgain = await loadArticleExcerpt('a:2');
    assert(empty === null && emptyAgain === null, 'an article without an excerpt resolves null');
    const callCount: number = calls.length;
    assert(callCount === 2, 'an empty excerpt is cached instead of refetching per repaint');
} finally {
    shims['fetch'] = realFetch;
    shims['window'] = realWindow;
    clearArticleExcerpts();
}
