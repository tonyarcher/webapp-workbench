// Service-worker smoke: API and authenticated requests must never enter caches;
// images cache-first; background sync fetches unread only with no open tab.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { assert } from '../smoke-assert';

const EXPIRED_TOKEN_OFFSET_SECONDS = 3600;
const MS_PER_SECOND = 1000;
const TOKEN_LIFETIME_SECONDS = 3600;

interface SwRequest {
    method: string;
    url: string;
    mode: string;
    destination?: string;
    headers: { has(name: string): boolean };
}

interface SwFetchEvent {
    request: SwRequest;
    respondWith(response: Promise<Response>): void;
    waitUntil?(promise: Promise<unknown>): void;
}

type FetchHandler = (event: SwFetchEvent) => void;
type SyncHandler = (event: { tag: string; waitUntil(promise: Promise<unknown>): void }) => void;

const template = await readFile(fileURLToPath(new URL('../sw.template.js', import.meta.url)), 'utf8');
const source = template.replaceAll('__ASSETS__', '[]').replaceAll('__CACHE_HASH__', "'test'");
let fetchHandler: FetchHandler | undefined;
const syncHandlers = new Map<string, SyncHandler>();
const origin = 'https://reader.example';
let cacheLookups = 0;
const fetchCalls: string[] = [];
const fetchInits: unknown[] = [];
let staticHit: Response | undefined;
let fetchImpl: (input: unknown, init?: unknown) => Promise<Response> = async () => new Response('network');
let clientsList: Array<{ postMessage?: () => void }> = [];
const shownNotifications: Array<{ title: string; options: { actions?: Array<{ action: string; title: string }> } }> =
    [];

function keyOf(req: unknown): string {
    if (typeof req === 'string') return req;
    if (req instanceof URL) return req.href;
    return (req as { url: string }).url;
}

const stores = new Map<string, Map<string, Response>>();
let failNextPut = false;
function memoryCache(name: string) {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name) as Map<string, Response>;
    return {
        put: async (req: unknown, res: Response) => {
            if (failNextPut) {
                failNextPut = false;
                throw new Error('QuotaExceeded');
            }
            store.set(keyOf(req), res.clone());
        },
        match: async (req: unknown) => {
            const hit = store.get(keyOf(req));
            return hit ? hit.clone() : undefined;
        },
        delete: async (req: unknown) => store.delete(keyOf(req)),
        keys: async () => [...store.keys()].map((url) => ({ url })),
        add: async () => undefined,
    };
}

runInNewContext(source, {
    URL,
    Response,
    Request,
    atob,
    btoa,
    fetch: async (input: unknown, init?: unknown) => {
        fetchCalls.push(typeof input === 'string' ? input : ((input as { url: string }).url ?? String(input)));
        fetchInits.push(init);
        return fetchImpl(input, init);
    },
    caches: {
        match: async () => {
            cacheLookups++;
            return staticHit;
        },
        open: async (name: string) => memoryCache(name),
    },
    self: {
        location: { origin },
        registration: {
            scope: `${origin}/times-up/`,
            showNotification: async (
                title: string,
                options: { actions?: Array<{ action: string; title: string }> },
            ) => {
                shownNotifications.push({ title, options });
            },
        },
        clients: {
            claim: async () => undefined,
            matchAll: async () => clientsList,
            openWindow: async () => undefined,
        },
        addEventListener: (type: string, handler: FetchHandler) => {
            if (type === 'fetch') fetchHandler = handler;
            else syncHandlers.set(type, handler as unknown as SyncHandler);
        },
    },
});
assert(fetchHandler !== undefined, 'service worker installs a fetch handler');
if (!fetchHandler) throw new Error('missing fetch handler');
const handler = fetchHandler;

function route(url: string, authorization = false, method = 'GET'): { responded: boolean; cached: boolean } {
    let responded = false;
    const before = cacheLookups;
    handler({
        request: {
            url,
            method,
            mode: 'cors',
            headers: { has: (name) => authorization && name.toLowerCase() === 'authorization' },
        },
        respondWith: () => {
            responded = true;
        },
    });
    return { responded, cached: cacheLookups > before };
}

const subpathApi = route(`${origin}/times-up/api/articles`);
assert(subpathApi.responded && !subpathApi.cached, 'subpath API requests bypass the cache');
const configuredApi = route(`${origin}/custom/api/articles`);
assert(configuredApi.responded && !configuredApi.cached, 'configured API prefixes bypass the cache');
const identityApi = route(`${origin}/user-api/oauth/authorize`);
assert(identityApi.responded && !identityApi.cached, 'identity API paths bypass the cache');
const authorized = route(`${origin}/times-up/assets/app.js`, true);
assert(authorized.responded && !authorized.cached, 'authorized requests bypass the cache');
const staticAsset = route(`${origin}/times-up/assets/app.js`);
assert(staticAsset.responded && staticAsset.cached, 'static assets remain cacheable');
assert(!route(`${origin}/times-up/api/articles`, false, 'POST').responded, 'non-GET requests are left to the browser');
assert(!route('https://other.example/data').responded, 'cross-origin requests are left to the browser');

// ---- image runtime caching (H1) ----
async function dispatchFetch(request: SwRequest): Promise<Response> {
    let promise: Promise<Response> | undefined;
    handler({
        request,
        respondWith: (p) => {
            promise = p;
        },
        waitUntil: () => undefined,
    });
    if (!promise) throw new Error('fetch handler did not respond');
    return promise;
}

fetchImpl = async () => new Response('img-bytes');
fetchCalls.length = 0;
const imageRequest: SwRequest = {
    method: 'GET',
    url: 'https://images.example/a.jpg',
    mode: 'no-cors',
    destination: 'image',
    headers: { has: () => false },
};
const firstImage = await dispatchFetch(imageRequest);
assert((await firstImage.text()) === 'img-bytes', 'first image fetch goes to network');
assert(
    fetchCalls.filter((u) => u.includes('images.example/a.jpg')).length === 1,
    'first image fetch hits the network once',
);
const secondImage = await dispatchFetch(imageRequest);
assert((await secondImage.text()) === 'img-bytes', 'second image fetch is served from cache');
const imageCache = memoryCache('times-up-images');
assert((await imageCache.keys()).length === 1, 'image cache holds the fetched image');
failNextPut = true;
const quotaImage = await dispatchFetch({
    method: 'GET',
    url: 'https://images.example/quota.jpg',
    mode: 'no-cors',
    destination: 'image',
    headers: { has: () => false },
});
assert((await quotaImage.text()) === 'img-bytes', 'quota failure still delivers the network image');

// ---- static and navigation policy ----
staticHit = new Response('cached-asset');
fetchCalls.length = 0;
const cachedAsset = await dispatchFetch({
    method: 'GET',
    url: `${origin}/times-up/assets/app.js`,
    mode: 'cors',
    headers: { has: () => false },
});
assert((await cachedAsset.text()) === 'cached-asset', 'a cached static asset is served from cache');
assert(fetchCalls.length === 0, 'a cached static asset does not hit the network');
staticHit = undefined;

fetchImpl = async () => new Response('document');
fetchInits.length = 0;
const navigation = await dispatchFetch({
    method: 'GET',
    url: `${origin}/times-up/`,
    mode: 'navigate',
    headers: { has: () => false },
});
assert((await navigation.text()) === 'document', 'a navigation returns the network document');
assert(
    (fetchInits.at(-1) as { cache?: string } | undefined)?.cache === 'no-store',
    'navigation bypasses the HTTP cache so a stale document cannot pin deleted assets',
);

staticHit = new Response('offline-shell');
fetchImpl = async () => {
    throw new Error('offline');
};
const offline = await dispatchFetch({
    method: 'GET',
    url: `${origin}/times-up/`,
    mode: 'navigate',
    headers: { has: () => false },
});
assert((await offline.text()) === 'offline-shell', 'an offline navigation falls back to the cached shell');
staticHit = undefined;

// ---- background sync (H1): wakes clients, else fetches unread ----
async function dispatchSync(tag: string): Promise<void> {
    const syncHandler = syncHandlers.get('sync');
    if (!syncHandler) throw new Error('missing sync handler');
    let waited: Promise<unknown> | undefined;
    syncHandler({
        tag,
        waitUntil: (p) => {
            waited = p;
        },
    });
    await waited;
}

let wakes = 0;
clientsList = [
    {
        postMessage: () => {
            wakes++;
        },
    },
];
fetchCalls.length = 0;
await dispatchSync('times-up-sync');
assert(wakes === 1, 'sync with an open tab wakes it');
assert(fetchCalls.length === 0, 'sync with an open tab does not fetch in the worker');

const b64url = (value: string): string => Buffer.from(value, 'utf8').toString('base64url');
const makeJwt = (exp: number): string =>
    [b64url('{"alg":"RS256"}'), b64url(JSON.stringify({ sub: 'u1', exp })), 'sig'].join('.');
const authCache = memoryCache('times-up-bg-auth');
const stashUrl = `${origin}/times-up/bg-token.json`;
const futureExp = Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_LIFETIME_SECONDS;
await authCache.put(
    stashUrl,
    new Response(JSON.stringify({ access: makeJwt(futureExp), apiBase: `${origin}/times-up/api` })),
);
clientsList = [];
fetchCalls.length = 0;
fetchImpl = async (input: unknown) => {
    const url = typeof input === 'string' ? input : ((input as { url: string }).url ?? '');
    if (url.includes('/articles?')) {
        return Response.json({
            items: [
                {
                    id: 'x1',
                    title: 'BG story',
                    content: '<p>hi</p><img src="https://images.example/bg.jpg">',
                },
            ],
        });
    }
    return new Response('bgimg');
};
await dispatchSync('times-up-sync');
assert(
    fetchCalls.some((u) => u.includes('/articles?')),
    'no-tab sync fetches the unread head',
);
const syncCache = memoryCache('times-up-bg-sync');
const payloadHit = await syncCache.match(`${origin}/times-up/bg-unread.json`);
assert(!!payloadHit, 'no-tab sync caches the unread payload');
assert((await payloadHit?.text())?.includes('BG story') ?? false, 'cached payload carries the article');
assert((await imageCache.keys()).length >= 2, 'background sync caches article images');

await authCache.put(
    stashUrl,
    new Response(
        JSON.stringify({
            access: makeJwt(Math.floor(Date.now() / MS_PER_SECOND) - EXPIRED_TOKEN_OFFSET_SECONDS),
            apiBase: `${origin}/times-up/api`,
        }),
    ),
);
fetchCalls.length = 0;
await dispatchSync('times-up-sync');
assert(!fetchCalls.some((u) => u.includes('/articles?')), 'expired stashed token skips the background fetch');
// ---- push notifications carry Open/Dismiss actions (S5) ----
const pushHandler = syncHandlers.get('push') as unknown as
    | ((event: { data: { json(): unknown }; waitUntil(p: Promise<unknown>): void }) => void)
    | undefined;
assert(pushHandler !== undefined, 'service worker installs a push handler');
pushHandler!({
    data: { json: () => ({ title: 'Times Up', body: '2 new stories', data: { route: '/today' } }) },
    waitUntil: () => undefined,
});
assert(shownNotifications.length === 1, 'push shows exactly one notification');
const actions = shownNotifications[0]!.options.actions;
assert(actions !== undefined, 'push notification declares actions');
assert(
    JSON.stringify(actions) ===
        JSON.stringify([
            { action: 'open', title: 'Open' },
            { action: 'dismiss', title: 'Dismiss' },
        ]),
    'push actions are Open and Dismiss',
);
assert(syncHandlers.has('notificationclose'), 'service worker installs a notificationclose handler');
const closeHandler = syncHandlers.get('notificationclose') as unknown as (() => void) | undefined;
closeHandler!();
// ---- push wake also refreshes the unread head when the token is fresh (S6) ----
await authCache.put(
    stashUrl,
    new Response(JSON.stringify({ access: makeJwt(futureExp), apiBase: `${origin}/times-up/api` })),
);
fetchCalls.length = 0;
let pushWaited: Promise<unknown> | undefined;
pushHandler!({
    data: { json: () => ({ title: 'Times Up', body: '2 new stories', data: { route: '/alerts' } }) },
    waitUntil: (promise) => {
        pushWaited = promise;
    },
});
await pushWaited;
assert(
    fetchCalls.some((u) => u.includes('/articles?unreadOnly=1')),
    'push wake fetches the unread head while the stashed token is fresh',
);
// With a tab open, the push wake must not fetch in the worker (S6 policy).
clientsList = [{}];
fetchCalls.length = 0;
pushHandler!({
    data: { json: () => ({ title: 'Times Up', body: '1 new story', data: { route: '/alerts' } }) },
    waitUntil: (promise) => {
        pushWaited = promise;
    },
});
await pushWaited;
assert(
    !fetchCalls.some((u) => u.includes('/articles?unreadOnly=1')),
    'push wake with an open tab leaves fetching to the tab',
);
clientsList = [];
