// Foreground feed-sync scheduling: pure gate before any timers or fetches.
import { assert } from '../smoke-assert';

{
    const { autoSyncDue } = await import('../../src/services/syncing/foreground-sync');
    const base = { hidden: false, focused: true, lastSyncAt: 0, now: 0, gapMs: 60_000 };
    assert(autoSyncDue({ ...base, now: 60_000 }), 'foreground sync runs when visible, focused, and past the gap');
    assert(!autoSyncDue({ ...base, hidden: true, now: 60_000 }), 'foreground sync skips a hidden tab');
    assert(!autoSyncDue({ ...base, focused: false, now: 60_000 }), 'foreground sync skips an unfocused tab');
    assert(!autoSyncDue({ ...base, now: 59_999 }), 'foreground sync waits for the gap after a recent run');

    const { areHighlightsEnabled, loadRowHighlights, setHighlightsEnabled } = await import(
        '../../src/services/content/highlights'
    );
    assert(areHighlightsEnabled(), 'row highlights default on');
    setHighlightsEnabled(false);
    assert((await loadRowHighlights('a1')) === null, 'disabled row highlights return null without fetching');
    setHighlightsEnabled(true);
    assert(areHighlightsEnabled(), 'row highlights re-enable from storage');
}

// Auto wake: syncs server + refreshes counts only. No article/feed reload.
{
    const events: string[] = [];
    const fetchUrls: string[] = [];
    const g = globalThis as Record<string, unknown>;
    const prevWindow = g['window'];
    const prevDocument = g['document'];
    const prevLocalStorage = g['localStorage'];
    const prevFetch = g['fetch'];

    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const win = {
        dispatchEvent: (e: { type: string }) => {
            events.push(e.type);
            return true;
        },
        addEventListener: (type: string, fn: (...args: unknown[]) => void) => {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type)!.add(fn);
        },
        removeEventListener: (type: string, fn: (...args: unknown[]) => void) => {
            listeners.get(type)?.delete(fn);
        },
        setTimeout: (fn: (...args: unknown[]) => void) => {
            fn();
            return 1;
        },
        clearTimeout: () => undefined,
        clearInterval: () => undefined,
    };
    g['window'] = win;
    g['document'] = {
        hidden: false,
        hasFocus: () => true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    };
    const SECOND_MS = 1000;
    const TOKEN_TTL_SECONDS = 3600;
    const mem = new Map<string, string>([
        [
            'times-up.auth.tokens',
            JSON.stringify({
                access: 'a.b.c',
                refresh: 'r',
                exp: Math.floor(Date.now() / SECOND_MS) + TOKEN_TTL_SECONDS,
            }),
        ],
    ]);
    g['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => {
            mem.set(k, v);
        },
        removeItem: (k: string) => {
            mem.delete(k);
        },
        clear: () => {
            mem.clear();
        },
    };
    g['fetch'] = async (input: unknown) => {
        const url = String((input as { url?: string })?.url ?? input);
        fetchUrls.push(url);
        return new Response(JSON.stringify({ ok: true, queued: 0, feeds: [], counts: {}, savedSearchCounts: {} }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    };

    try {
        const { startForegroundSync, triggerForegroundSync, stopForegroundSync } = await import(
            '../../src/services/syncing/foreground-sync'
        );
        const { queryClient } = await import('../../src/packages/data/query');
        let articleInvalidations = 0;
        let libraryInvalidations = 0;
        const origInvalidate = queryClient.invalidateQueries.bind(queryClient);
        (queryClient as unknown as { invalidateQueries: (arg: unknown) => Promise<unknown> }).invalidateQueries =
            async (arg: unknown) => {
                const key = (arg as { queryKey?: unknown[] })?.queryKey;
                if (Array.isArray(key) && key[0] === 'articles') articleInvalidations += 1;
                if (Array.isArray(key) && key[0] === 'library') libraryInvalidations += 1;
                return origInvalidate(arg as never);
            };

        stopForegroundSync();
        startForegroundSync(() => ['feed-1']);
        triggerForegroundSync();
        // let async runSync settle (microtasks + immediate timeout stub)
        const TICK_COUNT = 20;
        for (let i = 0; i < TICK_COUNT; i++) await Promise.resolve();

        assert(
            fetchUrls.some((u) => u.includes('/sync')),
            'auto wake requests a server sync',
        );
        assert(!events.includes('feeds-refreshed'), 'auto wake does not dispatch feeds-refreshed');
        assert(articleInvalidations === 0, 'auto wake does not invalidate article queries');
        assert(libraryInvalidations > 0, 'auto wake invalidates library (counts refresh)');

        stopForegroundSync();
        (queryClient as unknown as { invalidateQueries: typeof origInvalidate }).invalidateQueries = origInvalidate;
    } finally {
        if (prevWindow === undefined) delete g['window'];
        else g['window'] = prevWindow;
        if (prevDocument === undefined) delete g['document'];
        else g['document'] = prevDocument;
        if (prevLocalStorage === undefined) delete g['localStorage'];
        else g['localStorage'] = prevLocalStorage;
        g['fetch'] = prevFetch;
    }
}
