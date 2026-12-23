// Concurrent stored-body reads share one request; nothing is retained after.
import { articlesApi } from '../../src/services/api/articles/api-articles';
import { assert } from '../smoke-assert';

const TOKEN_TTL_SECONDS = 900;
const MILLIS_PER_SECOND = 1000;
const SHARED_READ_CALLS: number = 1;
const RETAINED_READ_CALLS: number = 2;
const SECOND_ARTICLE_CALLS: number = 3;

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
let release!: () => void;
const gate = new Promise<void>((resolve) => {
    release = resolve;
});
shims['fetch'] = async (url: unknown) => {
    calls.push(String(url));
    await gate;
    return new Response('full body', { status: 200 });
};

try {
    const first = articlesApi.body('a:1');
    const second = articlesApi.body('a:1');
    release();
    const [one, two] = await Promise.all([first, second]);
    assert(one === 'full body' && two === one, 'concurrent body reads resolve the same text');
    assert(calls.length === SHARED_READ_CALLS, 'concurrent body reads share one request');
    assert(calls[0]!.endsWith('/api/articles/a%3A1/body.raw'), 'body reads use the stored-body route');

    release = () => undefined;
    await articlesApi.body('a:1');
    assert(calls.length === RETAINED_READ_CALLS, 'a settled body read is not retained, so extraction can replace it');
    await articlesApi.body('a:2');
    assert(calls.length === SECOND_ARTICLE_CALLS, 'a different article reads its own body');
} finally {
    shims['fetch'] = realFetch;
    shims['window'] = realWindow;
}
