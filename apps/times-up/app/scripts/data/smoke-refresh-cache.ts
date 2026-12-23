// Refresh smoke: the reload after ingest must not reuse the page cache the
// pre-ingest reload just filled. Run by scripts/smoke.ts.
import { assert } from '../smoke-assert';

{
    const { refreshViewAction } = await import('../../src/web-components/article-list/loading/article-list-refresh');
    const { queryClient } = await import('../../src/packages/data/query');
    const shims = globalThis as Record<string, unknown>;
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
    shims['window'] = { dispatchEvent: () => false };
    const store = shims['localStorage'] as { setItem: (k: string, v: string) => void } | undefined;
    store?.setItem(
        'times-up.auth.tokens',
        JSON.stringify({ access: 'test-access', refresh: 'r', exp: Math.floor(Date.now() / 1000) + 900 }),
    );
    shims['fetch'] = async (url: unknown) => {
        const body = String(url).includes('/api/sync') ? { queued: 1 } : { counts: {} };
        return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const pageKey = ['articles', 'page', { scope: 'folder:f1' }] as const;
    let resets = 0;
    let secondResetInvalidated = false;
    try {
        queryClient.setQueryData(['library'], {
            folders: [{ id: 'f1', title: 'Folder', createdAt: 0 }],
            feeds: [{ id: 'a', title: 'A', url: 'https://a.example', folderIds: ['f1'], unread: 0, addedAt: 0 }],
            savedSearches: [],
        });
        queryClient.setQueryData(pageKey, { items: [] });
        const host = {
            view: { kind: 'folder', id: 'f1' },
            refreshJobs: new Map<string, Promise<void>>(),
            setRefreshingKey: () => {},
            libraryFeeds: () => [],
            refreshTick: async () => {},
            isAlive: () => true,
            reset: async () => {
                resets += 1;
                if (resets === 1) queryClient.setQueryData(pageKey, { items: [] });
                else secondResetInvalidated = queryClient.getQueryState(pageKey)?.isInvalidated ?? false;
            },
        } as never;
        await refreshViewAction(host, 'folder:f1');
    } finally {
        queryClient.clear();
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
    }
    assert(resets === 2, 'refresh reloads on queue and after ingest');
    assert(secondResetInvalidated, 'the post-ingest reload drops the page cache the first reset filled');
}
