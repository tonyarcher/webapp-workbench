/* Service worker: network-first shell caching. API, authenticated, and
   cross-origin requests are never intercepted — the app needs a live
   connection for feed data. Documents are fetched bypassing the HTTP cache
   and stored only as the offline fallback; the document is not precached,
   because it must never be served stale from install time.
   All paths are scope-relative so the app can be served from a subpath;
   VERSION is stamped per build by scripts/util/stamp-sw.mjs. */
const VERSION = 'eb-v1';
const CACHE_PREFIX = 'eb-';
const SHELL = ['./manifest.webmanifest'];
const INDEX_FALLBACK = new URL('./index.html', self.registration.scope).href;
const SCOPE_PATH = new URL(self.registration.scope).pathname;
const API_PATH_PATTERN = /(?:^|\/)(?:api|[\w-]*-api)(?:\/|$)/;
const MAX_RUNTIME_ENTRIES = 300;

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches
            .open(VERSION)
            // tolerant precache: a missing optional entry must not fail install
            .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== VERSION)
                        .map((key) => caches.delete(key)),
                ),
            )
            .then(() => self.clients.claim()),
    );
});

async function trimRuntimeCache(cache) {
    const keys = await cache.keys();
    if (keys.length > MAX_RUNTIME_ENTRIES) {
        await Promise.all(keys.slice(0, keys.length - MAX_RUNTIME_ENTRIES).map((request) => cache.delete(request)));
    }
}

/** Cache write is best-effort: quota/trim failures must never fail the load. */
function storeResponse(event, response, key) {
    if (!response.ok || response.type !== 'basic') return;
    const store = caches
        .open(VERSION)
        .then(async (cache) => {
            await cache.put(key, response.clone());
            await trimRuntimeCache(cache);
        })
        .catch(() => {});
    if (typeof event.waitUntil === 'function') event.waitUntil(store);
}

function isDocumentRequest(request, url) {
    return request.mode === 'navigate' || url.href === INDEX_FALLBACK || url.pathname === SCOPE_PATH;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    // Never intercept authenticated or API traffic, whatever prefix the
    // gateway mounts it under (/api, /user-api, /silo/api, this app's /api).
    if (request.headers.has('Authorization') || API_PATH_PATTERN.test(url.pathname)) return;

    if (isDocumentRequest(request, url)) {
        event.respondWith(
            fetch(request, { cache: 'no-store' })
                .then((response) => {
                    storeResponse(event, response, INDEX_FALLBACK);
                    return response;
                })
                .catch(() => caches.match(INDEX_FALLBACK)),
        );
        return;
    }

    event.respondWith(
        fetch(request)
            .then((response) => {
                storeResponse(event, response, request);
                return response;
            })
            .catch(() => caches.match(request)),
    );
});
