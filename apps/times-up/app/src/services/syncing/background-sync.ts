// Browser background refresh (S6/H1). The service worker wakes open tabs;
// the tab runs the existing foreground sync. With no tab open, the worker
// may fetch the unread head using the access token stashed below (only
// while it is fresh) and cache payload + images for the next open to drain
// into IndexedDB. No refresh token crosses into the worker.
//
// Platform ceiling (S8): access tokens live 15 minutes, so the 12-hour
// periodic sync almost never finds a fresh stash after the last tab
// closes. Push wakes are the practical closed-tab refresh chance: they
// often arrive soon after a session while the stash may still be valid.

const SYNC_TAG = 'times-up-sync';
const PERIODIC_TAG = 'times-up-periodic';
const WAKE_MESSAGE = 'times-up:background-sync';
const HOURS_PER_PERIOD = 12;
const MS_PER_SECOND = 1000;
const PERIODIC_INTERVAL_MS = HOURS_PER_PERIOD * 60 * 60 * MS_PER_SECOND;
export const BG_SYNC_CACHE = 'times-up-bg-sync';
const BG_AUTH_CACHE = 'times-up-bg-auth';
const BG_UNREAD_KEY = 'bg-unread.json';
const BG_TOKEN_KEY = 'bg-token.json';

function bgUrl(key: string): string {
    const origin = typeof location !== 'undefined' ? location.origin : 'http://localhost';
    const basePath = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/';
    return new URL(key, `${origin}${basePath}`).href;
}

/** Stash the current access token (never the refresh token) for worker fetches. */
export async function stashBackgroundToken(): Promise<void> {
    try {
        if (typeof window === 'undefined' || typeof caches === 'undefined') return;
        const { getAccessToken, tokenExp } = await import('../auth');
        const { apiUrl } = await import('../api/api-client');
        const access = await getAccessToken();
        if (!access) return;
        const apiBase = new URL(apiUrl('/'), location.origin).toString().replace(/\/$/, '');
        const cache = await caches.open(BG_AUTH_CACHE);
        await cache.put(
            bgUrl(BG_TOKEN_KEY),
            new Response(JSON.stringify({ access, exp: tokenExp(access), apiBase }), {
                headers: { 'Content-Type': 'application/json' },
            }),
        );
    } catch {
        // Stash is best-effort; foreground sync remains authoritative.
    }
}

/**
 * Merge a worker-fetched unread payload into IndexedDB. Only articles the
 * library does not have yet are stored; the normal foreground sync still
 * owns freshness for everything else.
 */
export async function drainBackgroundUnread(): Promise<number> {
    try {
        if (typeof caches === 'undefined') return 0;
        const cache = await caches.open(BG_SYNC_CACHE);
        const key = bgUrl(BG_UNREAD_KEY);
        const hit = await cache.match(key);
        if (!hit) return 0;
        const data = (await hit.json().catch(() => null)) as { items?: unknown } | null;
        await cache.delete(key);
        const items = Array.isArray(data?.items) ? data.items : [];
        if (!items.length) return 0;
        const { getDb } = await import('../../db/db');
        const { reconcileUnreadCounts } = await import('../../db/db-query');
        const db = await getDb();
        const tx = db.transaction('articles', 'readwrite');
        const store = tx.objectStore('articles');
        let added = 0;
        for (const raw of items) {
            const item = raw as Record<string, unknown>;
            if (typeof item['id'] !== 'string' || !item['id'] || typeof item['title'] !== 'string') continue;
            if (await store.get(item['id'])) continue;
            await store.put({
                ...(item as unknown as import('../../packages/core/types').Article),
                content:
                    typeof item['content'] === 'string'
                        ? item['content']
                        : typeof item['summary'] === 'string'
                          ? item['summary']
                          : '',
                read: item['read'] === 1 ? 1 : 0,
                starred: item['starred'] === true,
            });
            added++;
        }
        await tx.done;
        if (added) await reconcileUnreadCounts();
        return added;
    } catch {
        return 0;
    }
}

type SyncRegistration = ServiceWorkerRegistration & {
    sync?: unknown;
    periodicSync?: unknown;
};

let wake: (() => void) | null = null;
/** Serialize lifecycle changes so sign-out always unregisters after an in-flight start. */
let lifecycle: Promise<void> = Promise.resolve();

function enqueue(task: () => Promise<void>): Promise<void> {
    lifecycle = lifecycle.then(task, task);
    return lifecycle;
}

function onMessage(event: MessageEvent): void {
    if (event.data?.type === WAKE_MESSAGE) wake?.();
}

async function registration(): Promise<SyncRegistration | null> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    const worker = navigator.serviceWorker;
    if (!worker || typeof worker.getRegistration !== 'function') return null;
    return (await worker.getRegistration().catch(() => null)) ?? null;
}

/** Browsers expose partial Sync APIs; ignore missing or non-function methods. */
async function invoke(manager: unknown, method: 'register' | 'unregister', ...args: unknown[]): Promise<void> {
    if (!manager || typeof manager !== 'object') return;
    const fn = (manager as Record<string, unknown>)[method];
    if (typeof fn !== 'function') return;
    try {
        await (fn as (...values: unknown[]) => Promise<unknown>).apply(manager, args);
    } catch {
        // Unsupported or rejected browser registration; foreground sync remains.
    }
}

async function register(reg: SyncRegistration): Promise<void> {
    await invoke(reg.sync, 'register', SYNC_TAG);
    await invoke(reg.periodicSync, 'register', PERIODIC_TAG, { minInterval: PERIODIC_INTERVAL_MS });
}

async function unregister(reg: SyncRegistration): Promise<void> {
    await invoke(reg.sync, 'unregister', SYNC_TAG);
    await invoke(reg.periodicSync, 'unregister', PERIODIC_TAG);
}

/** Register when supported, and forward worker wakes to the tab's sync loop. */
export function startBackgroundSync(onWake: () => void): Promise<void> {
    return enqueue(async () => {
        if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
        const worker = navigator.serviceWorker;
        if (!worker || typeof worker.addEventListener !== 'function' || wake) return;
        wake = onWake;
        worker.addEventListener('message', onMessage);
        const reg = await registration();
        if (reg) await register(reg);
        void stashBackgroundToken();
        void drainBackgroundUnread();
    });
}

/** Sign-out: stop waking tabs and remove every browser registration. */
export function stopBackgroundSync(): Promise<void> {
    return enqueue(async () => {
        wake = null;
        if (typeof navigator === 'undefined') return;
        const worker = navigator.serviceWorker;
        if (!worker || typeof worker.removeEventListener !== 'function') return;
        worker.removeEventListener('message', onMessage);
        const reg = await registration();
        if (reg) await unregister(reg);
        try {
            if (typeof caches !== 'undefined') {
                const cache = await caches.open(BG_AUTH_CACHE);
                await cache.delete(bgUrl(BG_TOKEN_KEY));
            }
        } catch {
            // Stash cleanup is best-effort; an expired token fetches nothing.
        }
    });
}
