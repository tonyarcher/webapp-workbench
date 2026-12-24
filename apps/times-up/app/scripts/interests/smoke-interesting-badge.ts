// Interesting badge counts: unread-only ranking, never read rows.
// Split from smoke-interesting.ts to keep both files under the 500-line ceiling.
import { assert } from '../smoke-assert';
import * as f from './smoke-interesting-fixtures';

const TOKEN_TTL_SECONDS = 900;
const MILLIS_PER_SECOND = 1000;
const ONE_HOME_CALL: number = 1;
const TWO_HOME_CALLS: number = 2;

// ---- the badge counts interesting unread, never read rows ----
{
    const { computeCount } = await import('../../src/services/interests/interesting-counts-refresh');
    const { setInterestingHideRead } = await import('../../src/services/interests/interesting-counts');
    const { saveWordMap, saveInterestingStrictness } = await import(
        '../../src/services/interests/interesting-settings'
    );

    const shims = globalThis as Record<string, unknown>;
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    saveWordMap({ rust: 4, guide: 1 });
    saveInterestingStrictness('f1', 0);
    const article = (i: number, read: 0 | 1) => ({
        id: `a${i}`,
        feedId: 'feed1',
        guid: `a${i}`,
        title: `Rust Guide ${i}`,
        published: i,
        fetchedAt: 0,
        read,
        starred: false,
        popularity: 1,
        hot: 0,
    });
    const batch = Array.from({ length: 40 }, (_, i) => article(i, 0));
    assert(
        computeCount('f1', batch, {}) === f.RANKED_BATCH_SIZE,
        'the Interesting badge counts the whole ranked batch, not the page',
    );
    const mixed = batch.map((a, i) => ({ ...a, read: (i < 10 ? 1 : 0) as 0 | 1 }));
    assert(computeCount('f1', mixed, {}) === f.MIXED_BATCH_SIZE, 'read rows never inflate the Interesting badge');
    setInterestingHideRead('f1', true);
    assert(
        computeCount('f1', mixed, {}) === f.MIXED_BADGE_COUNT,
        'the transient hide-read switch no longer changes the badge',
    );
    setInterestingHideRead('f1', false);
}

// ---- one aggregate request covers every enabled Interesting folder ----
{
    const { refreshInterestingCounts } = await import('../../src/services/interests/interesting-counts-refresh');
    const { loadInterestingCount } = await import('../../src/services/interests/interesting-counts');
    const { queryClient } = await import('../../src/packages/data/query');
    const { saveInterestingShadow, saveInterestingOrder, saveInterestingStrictness } = await import(
        '../../src/services/interests/interesting-settings'
    );
    const shims = globalThis as Record<string, unknown>;
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    shims['window'] = { dispatchEvent: () => false };
    mem.set(
        'times-up.auth.tokens',
        JSON.stringify({
            access: 't',
            refresh: 'r',
            exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + TOKEN_TTL_SECONDS,
        }),
    );
    let homeCalls = 0;
    const homeBodies: Array<Record<string, unknown>> = [];
    shims['fetch'] = async (url: unknown, init?: RequestInit) => {
        if (String(url).includes('/articles/home')) {
            homeCalls += 1;
            homeBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
            return new Response(
                JSON.stringify({
                    generatedAt: 1,
                    sections: [
                        { folderId: 'f1', title: 'One', matched: 1, articles: [] },
                        { folderId: 'f2', title: 'Two', matched: 2, articles: [] },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
        }
        return new Response(JSON.stringify({ items: [], nextCursor: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    };
    try {
        queryClient.clear();
        const { saveInterestingUnreadOnly } = await import('../../src/services/interests/interesting-settings');
        saveInterestingShadow({ f1: true, f2: true });
        saveInterestingOrder(['f1', 'f2']);
        saveInterestingStrictness('f1', 0);
        saveInterestingStrictness('f2', 0);
        saveInterestingUnreadOnly(false);
        queryClient.setQueryData(['library'], {
            folders: [
                { id: 'f1', title: 'One', createdAt: 0 },
                { id: 'f2', title: 'Two', createdAt: 1 },
            ],
            feeds: [],
            savedSearches: [],
        });
        await refreshInterestingCounts(true);
        assert(homeCalls === ONE_HOME_CALL, 'one aggregate call covers every Interesting folder');
        assert(
            homeBodies.every((body) => body['unreadOnly'] === false),
            'badge counts rank the same full batch as the list and filter read rows server-side',
        );
        assert(loadInterestingCount('f1') === 1, 'the first folder badge comes from the aggregate matched count');
        assert(loadInterestingCount('f2') === 2, 'the second folder badge comes from the aggregate matched count');
        await refreshInterestingCounts(false);
        assert(homeCalls === ONE_HOME_CALL, 'a pass without a data change reuses the aggregate');
        await refreshInterestingCounts(true);
        assert(homeCalls === TWO_HOME_CALLS, 'a forced pass drops the aggregate');
    } finally {
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
        queryClient.clear();
    }
}
