// Service worker template — do not edit dist/sw.js (it's generated).
// `npm run build` rewrites dist/sw.js via scripts/write-sw.mjs, embedding the
// hashed bundle list (__ASSETS__) and a content-derived cache name
// (__CACHE_HASH__) so updated builds always get fresh caches without manual
// version bumps.
//
// Strategy: precache every hashed build asset and the PWA files on install
// (fresh installs work fully offline on the first relaunch), cache-first for
// same-origin static assets, network-first for navigations with an offline
// fallback to the cached index.html. The document itself is NOT precached:
// it carries the runtime config block (the API origin) the publish renders
// per environment, so it must never be served from a stale precached copy.
// A successful navigation caches the document only as the offline fallback.
//
// Cache policy by resource:
// | Resource                         | Policy                                  | Store            |
// | -------------------------------- | --------------------------------------- | ---------------- |
// | Hashed app shell / static assets | precache on install, then cache-first    | CACHE            |
// | Navigation document              | network-first (no-store), offline copy  | CACHE (index)    |
// | API and authenticated requests   | bypass the worker cache entirely        | browser HTTP     |
// | Article images (any origin)      | cache-first, bounded to 500 entries     | IMAGE_CACHE      |
// | Background token / unread head   | explicit stashes, never the shell cache | BG_AUTH, BG_SYNC |

const MS_PER_SECOND = 1000;
const MAX_FETCHED_URLS = 50;
const ASSETS = __ASSETS__;
const CACHE = 'times-up-' + __CACHE_HASH__;
const CACHE_PREFIX = 'times-up-';
const LEGACY_CACHE_PREFIX = 'rss-reader-';
// Scope-relative shell URL so the offline fallback matches the navigation URL
// both at the app root and under a subpath like /times-up/.
const INDEX = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE).then(async (cache) => {
            await Promise.all(ASSETS.map((url) => cache.add(url).catch(() => {})));
        }),
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter(
                            (key) =>
                                (key.startsWith(CACHE_PREFIX) || key.startsWith(LEGACY_CACHE_PREFIX)) && key !== CACHE,
                        )
                        .map((key) => caches.delete(key)),
                ),
            )
            .then(() => self.clients.claim()),
    );
});

const IMAGE_CACHE = 'times-up-images';
const IMAGE_CACHE_LIMIT = 500;
const BG_AUTH_CACHE = 'times-up-bg-auth';
const BG_SYNC_CACHE = 'times-up-bg-sync';

async function trimImageCache(cache) {
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - IMAGE_CACHE_LIMIT; i++) {
        await cache.delete(keys[i]);
    }
}

async function imageCacheFirst(event, request) {
    let cache = null;
    try {
        cache = await caches.open(IMAGE_CACHE);
    } catch {
        cache = null;
    }
    const cached = cache ? await cache.match(request).catch(() => undefined) : undefined;
    if (cached) return cached;
    const network = fetch(request);
    if (cache) {
        // Storing must never fail the load: cache write/trim errors (quota)
        // are swallowed after the network response is already on its way.
        const store = network
            .then(async (response) => {
                if (response.ok || response.type === 'opaque') {
                    try {
                        await cache.put(request, response.clone());
                        await trimImageCache(cache);
                    } catch {
                        // Quota or trim failure loses only the cached copy.
                    }
                }
            })
            .catch(() => {});
        event.waitUntil(store);
    }
    return network;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    // Article images (any origin) cache-first so read articles keep their
    // pictures offline; the cache is bounded by trimImageCache.
    if (request.destination === 'image') {
        event.respondWith(imageCacheFirst(event, request));
        return;
    }
    if (new URL(request.url).origin !== self.location.origin) return;

    const pathname = new URL(request.url).pathname;
    // Authenticated requests and every API prefix bypass the cache. The API
    // base can be same-origin under any configured prefix, not only /api.
    if (request.headers.has('Authorization') || /(?:^|\/)(?:api|[\w-]*-api)(?:\/|$)/.test(pathname)) {
        event.respondWith(fetch(request));
        return;
    }

    if (request.mode === 'navigate') {
        event.respondWith(
            // Bypass the HTTP cache: a revalidated-but-stale document pins old
            // hashed assets that a fresh deploy has already deleted (blank app).
            fetch(request, { cache: 'no-store' })
                .then((response) => {
                    // Only cache successful navigations so a server error can't
                    // overwrite the offline fallback.
                    if (response.ok) {
                        const copy = response.clone();
                        void caches.open(CACHE).then((cache) => cache.put(INDEX, copy));
                    }
                    return response;
                })
                .catch(() => caches.match(INDEX)),
        );
        return;
    }

    event.respondWith(
        caches.match(request).then((hit) => {
            if (hit) return hit;
            return fetch(request).then((response) => {
                if (response.ok && response.type === 'basic') {
                    const copy = response.clone();
                    void caches.open(CACHE).then((cache) => cache.put(request, copy));
                }
                return response;
            });
        }),
    );
});

// Background refresh (S6). The worker wakes open tabs; the tab's foreground
// sync owns the fetch and auth. No token or account state crosses the boundary.
function wakeClients() {
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) client.postMessage({ type: 'times-up:background-sync' });
    });
}

function jwtExp(token) {
    try {
        const part = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
        return JSON.parse(atob(part)).exp || 0;
    } catch {
        return 0;
    }
}

async function cacheArticleImages(items, cache) {
    const seen = new Set();
    let fetched = 0;
    for (const item of items) {
        const urls = [];
        if (item.image) urls.push(item.image);
        const html = `${item.content || ''} ${item.summary || ''}`;
        for (const match of html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) urls.push(match[1]);
        for (const url of urls) {
            if (seen.has(url) || fetched >= MAX_FETCHED_URLS) continue;
            seen.add(url);
            try {
                const res = await fetch(url);
                if (res.ok || res.type === 'opaque') {
                    await cache.put(url, res.clone());
                    fetched++;
                }
            } catch {
                // One bad image must not fail the background sync.
            }
        }
        if (fetched >= MAX_FETCHED_URLS) break;
    }
    await trimImageCache(cache);
}

/**
 * No open tab: fetch the unread head with the page-stashed access token
 * (only while it is still fresh) and cache payload + images for the page
 * to drain into IndexedDB on next open. Best-effort; page sync stays the
 * source of truth.
 */
/** Push-wake fetch only with no open tab; an open tab owns sync (see handleBackgroundSync). */
async function fetchWhenClosed() {
    try {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        if (!windows.length) await backgroundFetchUnread();
    } catch {
        // Best-effort only; the foreground loop remains authoritative.
    }
}

async function backgroundFetchUnread() {
    try {
        const authCache = await caches.open(BG_AUTH_CACHE);
        const stashUrl = new URL('bg-token.json', self.registration.scope).href;
        const stashRes = await authCache.match(stashUrl);
        if (!stashRes) return;
        const stash = await stashRes.json();
        if (!stash.access || !stash.apiBase) return;
        if (jwtExp(stash.access) < Date.now() / MS_PER_SECOND + 60) return;
        const res = await fetch(`${stash.apiBase}/articles?unreadOnly=1&limit=200&sort=newest`, {
            headers: { Authorization: `Bearer ${stash.access}`, 'X-Api-Version': '1' },
        });
        if (!res.ok) return;
        const data = await res.json();
        const syncCache = await caches.open(BG_SYNC_CACHE);
        const payloadUrl = new URL('bg-unread.json', self.registration.scope).href;
        await syncCache.put(
            payloadUrl,
            new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } }),
        );
        const imageCache = await caches.open(IMAGE_CACHE);
        await cacheArticleImages(Array.isArray(data.items) ? data.items : [], imageCache);
    } catch {
        // Background sync is best-effort; the foreground loop remains.
    }
}

async function handleBackgroundSync() {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (clients.length) {
        await wakeClients();
        return;
    }
    await backgroundFetchUnread();
}

self.addEventListener('sync', (event) => {
    if (event.tag === 'times-up-sync') event.waitUntil(handleBackgroundSync());
});

self.addEventListener('periodicsync', (event) => {
    if (event.tag === 'times-up-periodic') event.waitUntil(handleBackgroundSync());
});

// Notification clicks (S3/S5). The page sends a route it already parses; the
// worker keeps its own allow-list so notification data can never become an
// arbitrary navigation target. Routes are hash paths, matching the app router.
const NOTIFICATION_ROUTES = ['/alerts', '/brief', '/today'];

function notificationRoute(route) {
    if (typeof route !== 'string') return null;
    const path = route.split('?')[0];
    return NOTIFICATION_ROUTES.includes(path) ? path : null;
}

// Server Web Push (F3). Payloads carry counts and an app route only; the
// route passes the same allow-list as notification clicks.
self.addEventListener('push', (event) => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch {
        payload = {};
    }
    const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Times Up';
    const route = notificationRoute(payload.data && payload.data.route) || '/alerts';
    const body = typeof payload.body === 'string' ? payload.body : '';
    const tag = typeof payload.tag === 'string' ? payload.tag : 'times-up-push';
    const icon = new URL('icon-192.png', self.registration.scope).href;
    // Same Open/Dismiss actions locally shown notifications carry; a browser
    // without action support ignores them and the body click still routes.
    const actions = [
        { action: 'open', title: 'Open' },
        { action: 'dismiss', title: 'Dismiss' },
    ];
    // S6: a push wake is also the best closed-tab refresh chance — the
    // stashed access token is usually expired by periodic-sync time, but a
    // push often arrives soon after a session, while it may still be fresh.
    // backgroundFetchUnread is token-gated internally and never throws.
    event.waitUntil(
        Promise.allSettled([
            self.registration.showNotification(title, { body, tag, data: { route }, icon, badge: icon, actions }),
            fetchWhenClosed(),
        ]),
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    // A dismiss action (or a platform that reports no action) closes without
    // navigating; an open action or a body click opens the rows.
    const action = event.action || 'open';
    if (action === 'dismiss') return;
    const route = notificationRoute(event.notification.data && event.notification.data.route);
    const target = new URL(self.registration.scope);
    if (route) target.hash = `#${route}`;
    event.waitUntil(
        (async () => {
            try {
                const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                for (const client of windows) {
                    if (client.url.startsWith(self.registration.scope)) {
                        await client.focus();
                        await client.navigate(target.href);
                        return;
                    }
                }
            } catch {
                // Fall through to opening a window.
            }
            await self.clients.openWindow(target.href);
        })(),
    );
});

// Dismissal needs no server acknowledgement: payloads are count-only and
// nothing is recorded per notification. The handler exists so the close
// event has a defined path if per-notification reporting is ever added.
self.addEventListener('notificationclose', () => {});
