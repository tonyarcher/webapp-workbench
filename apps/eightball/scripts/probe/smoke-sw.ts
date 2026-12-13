// Eightball service-worker smoke: API/auth traffic bypasses the cache,
// documents bypass the HTTP cache and cache only as offline fallback, and
// activation prunes only this app's old caches on the shared origin.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { assert } from '../smoke-helpers';

interface SwResponse {
    ok: boolean;
    type: string;
    clone(): SwResponse;
    text(): Promise<string>;
}

class FakeResponse implements SwResponse {
    readonly type = 'basic';
    readonly ok: boolean;
    private readonly bodyText: string;

    constructor(bodyText: string, ok = true) {
        this.bodyText = bodyText;
        this.ok = ok;
    }

    clone(): SwResponse {
        return new FakeResponse(this.bodyText, this.ok);
    }

    async text(): Promise<string> {
        return this.bodyText;
    }
}

interface SwRequestLike {
    method: string;
    url: string;
    mode: string;
    headers: { has(name: string): boolean };
}

interface SwFetchEvent {
    request: SwRequestLike;
    respondWith(response: Promise<SwResponse>): void;
    waitUntil?(promise: Promise<unknown>): void;
}

type SwHandler = (event: SwFetchEvent) => void;
type SwActivateHandler = (event: { waitUntil(promise: Promise<unknown>): void }) => void;

function keyOf(req: unknown): string {
    if (typeof req === 'string') return req;
    if (req instanceof URL) return req.href;
    return (req as { url: string }).url;
}

class MemoryCache {
    readonly store = new Map<string, SwResponse>();
    failPut = false;

    async put(req: unknown, res: SwResponse): Promise<void> {
        if (this.failPut) throw new Error('QuotaExceeded');
        this.store.set(keyOf(req), res.clone());
    }

    async match(req: unknown): Promise<SwResponse | undefined> {
        const hit = this.store.get(keyOf(req));
        return hit ? hit.clone() : undefined;
    }

    async delete(req: unknown): Promise<boolean> {
        return this.store.delete(keyOf(req));
    }

    async keys(): Promise<{ url: string }[]> {
        return [...this.store.keys()].map((url) => ({ url }));
    }

    async add(): Promise<void> {}
}

const origin = 'https://reader.example';
const stores = new Map<string, MemoryCache>();
function openStore(name: string): MemoryCache {
    const existing = stores.get(name);
    if (existing) return existing;
    const created = new MemoryCache();
    stores.set(name, created);
    return created;
}

const cachesFake = {
    open: async (name: string) => openStore(name),
    match: async (req: unknown) => {
        for (const store of stores.values()) {
            const hit = await store.match(req);
            if (hit) return hit;
        }
        return undefined;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
};

interface FetchCall {
    url: string;
    cache: string | undefined;
}

const fetchCalls: FetchCall[] = [];
let fetchImpl: (input: unknown, init?: { cache?: string }) => Promise<SwResponse> = async () =>
    new FakeResponse('network');

let fetchHandler: SwHandler | undefined;
let activateHandler: SwActivateHandler | undefined;
const handlers = new Map<string, SwHandler | SwActivateHandler>();

const source = await readFile(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8');
runInNewContext(source, {
    URL,
    caches: cachesFake,
    fetch: async (input: unknown, init?: { cache?: string }) => {
        fetchCalls.push({
            url: String(input instanceof URL ? input.href : (input as { url: string }).url),
            cache: init?.cache,
        });
        return fetchImpl(input, init);
    },
    self: {
        location: { origin },
        registration: { scope: `${origin}/eightball/` },
        clients: {
            claim: async () => undefined,
            matchAll: async () => [],
        },
        addEventListener: (type: string, handler: SwHandler | SwActivateHandler) => {
            handlers.set(type, handler);
            if (type === 'fetch') fetchHandler = handler as SwHandler;
            if (type === 'activate') activateHandler = handler as SwActivateHandler;
        },
    },
});
assert(fetchHandler !== undefined, 'service worker installs a fetch handler');
if (!fetchHandler) throw new Error('missing fetch handler');
const handler = fetchHandler;

function fakeRequest(
    url: string,
    init: { method?: string; mode?: string; authorization?: boolean } = {},
): SwRequestLike {
    return {
        method: init.method ?? 'GET',
        url,
        mode: init.mode ?? 'cors',
        headers: { has: (name: string) => init.authorization === true && name.toLowerCase() === 'authorization' },
    };
}

async function dispatch(request: SwRequestLike): Promise<{ responded: boolean; response?: SwResponse }> {
    let promised: Promise<SwResponse> | undefined;
    const waits: Promise<unknown>[] = [];
    handler({
        request,
        respondWith: (p) => {
            promised = p;
        },
        waitUntil: (p) => {
            waits.push(Promise.resolve(p).catch(() => {}));
        },
    });
    if (!promised) return { responded: false };
    const response = await promised;
    await Promise.all(waits);
    return { responded: true, response };
}

export async function runSwTests(): Promise<void> {
    // ---- bypass: non-GET, cross-origin, authorized, and every API prefix ----
    assert(
        !(await dispatch(fakeRequest(`${origin}/eightball/assets/app.js`, { method: 'POST' }))).responded,
        'non-GET bypasses',
    );
    assert(!(await dispatch(fakeRequest('https://other.example/data'))).responded, 'cross-origin bypasses');
    assert(
        !(await dispatch(fakeRequest(`${origin}/eightball/assets/app.js`, { authorization: true }))).responded,
        'authorized requests bypass',
    );
    for (const path of [
        '/eightball/api/capabilities',
        '/user-api/oauth/authorize',
        '/silo/api/articles/picks?limit=1',
        '/api/articles',
        '/custom-api/things',
    ]) {
        const routed = await dispatch(fakeRequest(origin + path));
        assert(!routed.responded, `API path bypasses cache: ${path}`);
    }

    // ---- static assets: network-first, then cached under this version ----
    const assetUrl = `${origin}/eightball/assets/index-abc.js`;
    fetchImpl = async () => new FakeResponse('js-new');
    fetchCalls.length = 0;
    const firstAsset = await dispatch(fakeRequest(assetUrl));
    assert(firstAsset.responded && (await firstAsset.response?.text()) === 'js-new', 'static asset comes from network');
    assert(fetchCalls.filter((c) => c.url === assetUrl).length === 1, 'static asset fetched once');
    const versionCache = openStore('eb-v1');
    assert(versionCache.store.has(assetUrl), 'static asset cached');
    fetchImpl = async () => {
        throw new TypeError('offline');
    };
    const cachedAsset = await dispatch(fakeRequest(assetUrl));
    assert((await cachedAsset.response?.text()) === 'js-new', 'offline static asset comes from cache');

    // ---- quota failure on store never fails the network response ----
    versionCache.failPut = true;
    fetchImpl = async () => new FakeResponse('js-newer');
    const quotaAsset = await dispatch(fakeRequest(`${origin}/eightball/assets/index-def.js`));
    assert((await quotaAsset.response?.text()) === 'js-newer', 'quota failure still delivers the network asset');
    versionCache.failPut = false;

    // ---- navigations: HTTP cache bypassed, cached only as index fallback ----
    const indexUrl = `${origin}/eightball/index.html`;
    fetchImpl = async () => new FakeResponse('html-new');
    fetchCalls.length = 0;
    const nav = await dispatch(fakeRequest(`${origin}/eightball/`, { mode: 'navigate' }));
    assert((await nav.response?.text()) === 'html-new', 'navigation comes from network');
    assert(fetchCalls[0]?.cache === 'no-store', 'navigation fetch bypasses the HTTP cache');
    assert(versionCache.store.has(indexUrl), 'successful navigation caches the index fallback');
    fetchImpl = async () => {
        throw new TypeError('offline');
    };
    const offlineNav = await dispatch(fakeRequest(`${origin}/eightball/`, { mode: 'navigate' }));
    assert((await offlineNav.response?.text()) === 'html-new', 'offline navigation falls back to the cached index');

    // ---- activation prunes only this app's old caches on a shared origin ----
    await cachesFake.open('eb-old');
    await cachesFake.open('times-up-assets');
    assert(activateHandler !== undefined, 'service worker installs an activate handler');
    const waits: Promise<unknown>[] = [];
    activateHandler!({
        waitUntil: (p) => {
            waits.push(Promise.resolve(p).catch(() => {}));
        },
    });
    await Promise.all(waits);
    assert(!stores.has('eb-old'), 'activation prunes old eightball caches');
    assert(stores.has('times-up-assets'), 'activation leaves other apps caches alone');
    assert(stores.has('eb-v1'), 'activation keeps the current cache');
}
