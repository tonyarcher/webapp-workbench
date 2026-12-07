// Fetch-race smoke: superseded counts/feeds paints, busted cold-fetch restart,
// and last-starter-wins overlap resolution.
import { assert } from '../smoke-assert';

const POLL_ATTEMPTS = 20;
const TOKEN_TTL_SECONDS = 900;
const MILLIS_PER_SECOND = 1000;
const EXPECTED_FOLDER_UNREAD = 9;
const STRESS_LOOP_ITERATIONS = 200;
const FOLDER_POLL_ATTEMPTS = 50;
const EXPECTED_UNREAD_COUNT = 4;
const EXPECTED_CALLS_AFTER_BUST = 3;

// ---- superseded counts fetch cannot overwrite post-mark badges ----
{
    const { queryClient, fetchLibrary, bustCounts } = await import('../../src/packages/data/query');
    const shims = globalThis as Record<string, unknown>;
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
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
    const libBody = JSON.stringify({
        folders: [],
        feeds: [{ id: 'a', title: 'A', url: 'https://a.example/rss', folderIds: [], unread: 0, addedAt: 0 }],
    });
    let resolveStale!: (v: Response) => void;
    let firstCounts = true;
    // Annotated because the counter is incremented inside a fetch stub, which the
    // control-flow analysis cannot see. Without the annotation it stays narrowed to
    // the literal 0 and the later `=== 1` and `=== 3` comparisons read as impossible.
    let countsCalls: number = 0;
    shims['fetch'] = async (url: unknown) => {
        const path = String(url);
        if (path.endsWith('/api/library/counts')) {
            countsCalls += 1;
            if (firstCounts) {
                firstCounts = false;
                return new Promise<Response>((resolve) => {
                    resolveStale = resolve;
                });
            }
            return new Response(JSON.stringify({ counts: { a: 4 } }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        return new Response(path.endsWith('/api/library/feeds') ? libBody : JSON.stringify({ folders: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    };
    const json = (counts: Record<string, number>) =>
        new Response(JSON.stringify({ counts }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    try {
        bustCounts();
        const pendingA = fetchLibrary();
        for (let i = 0; i < POLL_ATTEMPTS && countsCalls === 0; i++) await new Promise((r) => setTimeout(r, 0));
        assert(countsCalls === 1, 'stale fetch reaches the counts gate');
        bustCounts();
        const mergedB = await fetchLibrary();
        assert(mergedB.feeds[0]!.unread === EXPECTED_UNREAD_COUNT, 'post-mark refetch paints exact badges');
        resolveStale(json({ a: 5 }));
        await pendingA;
        const cached = queryClient.getQueryData(['library']) as { feeds: Array<{ unread: number }> };
        assert(cached.feeds[0]!.unread === EXPECTED_UNREAD_COUNT, 'late superseded fetch cannot overwrite badges');
        bustCounts();
        await fetchLibrary();
        // Read through a number-typed local. `assert` is an assertion function, so the
        // `=== 1` above narrows the counter to the literal 1, and nothing the
        // compiler can see widens it again before this line -- the increment
        // happens inside a fetch stub. The annotation restores the declared type.
        const callsAfterBust: number = countsCalls;
        assert(callsAfterBust === EXPECTED_CALLS_AFTER_BUST, 'dropped fetch does not re-arm the throttle');
    } finally {
        queryClient.clear();
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
    }
}

// ---- superseded feeds fetch cannot overwrite post-mark badges ----
{
    const { queryClient, fetchLibrary, bustCounts } = await import('../../src/packages/data/query');
    const shims = globalThis as Record<string, unknown>;
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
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
    const feedA = JSON.stringify({
        feeds: [{ id: 'a', title: 'A', url: 'https://a.example/rss', folderIds: [], unread: 0, addedAt: 0 }],
    });
    let resolveStaleFeeds!: (v: Response) => void;
    let firstFeeds = true;
    let feedsCalls = 0;
    shims['fetch'] = async (url: unknown) => {
        const path = String(url);
        if (path.endsWith('/api/library/feeds')) {
            feedsCalls += 1;
            if (firstFeeds) {
                firstFeeds = false;
                return new Promise<Response>((resolve) => {
                    resolveStaleFeeds = resolve;
                });
            }
            return new Response(feedA, { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (path.endsWith('/api/library/counts')) {
            return new Response(JSON.stringify({ counts: { a: 4 } }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        return new Response(JSON.stringify({ folders: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    };
    try {
        queryClient.setQueryData(['library'], {
            folders: [],
            feeds: [{ id: 'a', title: 'A', url: 'https://a.example/rss', folderIds: [], unread: 5, addedAt: 0 }],
        });
        bustCounts();
        const pendingA = fetchLibrary();
        for (let i = 0; i < POLL_ATTEMPTS && feedsCalls === 0; i++) await new Promise((r) => setTimeout(r, 0));
        assert(feedsCalls === 1, 'stale fetch reaches the feeds gate');
        bustCounts();
        const mergedB = await fetchLibrary();
        assert(mergedB.feeds[0]!.unread === EXPECTED_UNREAD_COUNT, 'post-mark refetch paints exact badges');
        resolveStaleFeeds(new Response(feedA, { status: 200, headers: { 'Content-Type': 'application/json' } }));
        await pendingA;
        const cached = queryClient.getQueryData(['library']) as { feeds: Array<{ unread: number }> };
        assert(
            cached.feeds[0]!.unread === EXPECTED_UNREAD_COUNT,
            'late superseded feeds paint cannot overwrite badges',
        );
    } finally {
        queryClient.clear();
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
    }
}

// ---- busted cold fetch restarts instead of stranding ----
{
    const { queryClient, libraryKey, fetchLibrary, bustCounts, invalidateLibrary, QueryController } = await import(
        '../../src/packages/data/query'
    );
    const shims = globalThis as Record<string, unknown>;
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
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
    let resolveParkedFolders!: (v: Response) => void;
    let firstFolders = true;
    let foldersCalls = 0;
    const jsonHeaders = { status: 200, headers: { 'Content-Type': 'application/json' } };
    shims['fetch'] = async (url: unknown) => {
        const path = String(url);
        if (path.endsWith('/api/library/folders')) {
            foldersCalls += 1;
            if (firstFolders) {
                firstFolders = false;
                return new Promise<Response>((resolve) => {
                    resolveParkedFolders = resolve;
                });
            }
            return new Response(
                JSON.stringify({ folders: [{ id: 'f1', title: 'Tech', createdAt: 0, sortOrder: 0 }] }),
                jsonHeaders,
            );
        }
        if (path.endsWith('/api/library/feeds')) {
            return new Response(
                JSON.stringify({
                    feeds: [
                        { id: 'a', title: 'A', url: 'https://a.example/rss', folderIds: ['f1'], unread: 0, addedAt: 0 },
                    ],
                }),
                jsonHeaders,
            );
        }
        return new Response(JSON.stringify({ counts: { a: 9 } }), jsonHeaders);
    };
    const host = { addController(_: unknown) {}, requestUpdate() {} };
    const ctl = new QueryController(host as never, () => ({ queryKey: libraryKey, queryFn: () => fetchLibrary() }));
    const wired = ctl as unknown as { hostConnected(): void; hostDisconnected(): void };
    try {
        queryClient.clear();
        bustCounts();
        wired.hostConnected();
        for (let i = 0; i < FOLDER_POLL_ATTEMPTS && foldersCalls === 0; i++) await new Promise((r) => setTimeout(r, 0));
        assert(foldersCalls === 1, 'observer starts the cold fetch');
        bustCounts();
        await invalidateLibrary();
        resolveParkedFolders(new Response(JSON.stringify({ folders: [] }), jsonHeaders));
        for (let i = 0; i < STRESS_LOOP_ITERATIONS; i++) {
            const cur = queryClient.getQueryData(libraryKey) as { feeds: Array<{ unread: number }> } | undefined;
            if (cur && cur.feeds.length === 1 && cur.feeds[0]!.unread === EXPECTED_FOLDER_UNREAD) break;
            await new Promise((r) => setTimeout(r, 0));
        }
        const cached = queryClient.getQueryData(libraryKey) as { feeds: Array<{ unread: number }> };
        assert(
            cached.feeds.length === 1 && cached.feeds[0]!.unread === EXPECTED_FOLDER_UNREAD,
            'busted cold fetch restarts and paints exact badges',
        );
    } finally {
        wired.hostDisconnected();
        queryClient.clear();
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
    }
}

// ---- overlapping fetches resolve last-starter-wins ----
{
    const { queryClient, fetchLibrary, bustCounts } = await import('../../src/packages/data/query');
    const shims = globalThis as Record<string, unknown>;
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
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
    const feedAs = (title: string) =>
        JSON.stringify({
            feeds: [{ id: 'a', title, url: 'https://a.example/rss', folderIds: [], unread: 0, addedAt: 0 }],
        });
    let resolveStaleFeeds!: (v: Response) => void;
    let firstFeeds = true;
    const jsonHeaders = { status: 200, headers: { 'Content-Type': 'application/json' } };
    shims['fetch'] = async (url: unknown) => {
        const path = String(url);
        if (path.endsWith('/api/library/feeds')) {
            if (firstFeeds) {
                firstFeeds = false;
                return new Promise<Response>((resolve) => {
                    resolveStaleFeeds = resolve;
                });
            }
            return new Response(feedAs('B-new'), jsonHeaders);
        }
        if (path.endsWith('/api/library/counts')) {
            return new Response(JSON.stringify({ counts: {} }), jsonHeaders);
        }
        return new Response(JSON.stringify({ folders: [] }), jsonHeaders);
    };
    try {
        queryClient.clear();
        bustCounts();
        const pendingA = fetchLibrary();
        for (let i = 0; i < POLL_ATTEMPTS && firstFeeds; i++) await new Promise((r) => setTimeout(r, 0));
        const mergedB = await fetchLibrary();
        assert(mergedB.feeds[0]!.title === 'B-new', 'newer fetch paints');
        resolveStaleFeeds(new Response(feedAs('A-stale'), jsonHeaders));
        await pendingA;
        const cached = queryClient.getQueryData(['library']) as { feeds: Array<{ title: string }> };
        assert(cached.feeds[0]!.title === 'B-new', 'older overlapping fetch paints nothing');
    } finally {
        queryClient.clear();
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
    }
}
