import { apiUrl } from './api-client';
import { fetchSavedArticleContent } from './api-saved';
import {
    PACK_CACHE,
    clearPackManifest,
    collectPackImages,
    loadPackManifest,
    packBodyKey,
    packBodyText,
    packImageKey,
    planPack,
    savePackManifest,
    selectEvictions,
    type PackManifest,
} from './offline-pack';
import type { SavedArticleSnapshot } from '../types';

/** Cache keys are synthetic same-origin URLs: they are only ever read back
 *  through the cache itself, never navigated to or fetched by the app. */
export function packRequestUrl(key: string): string {
    return apiUrl(`/offline/${encodeURIComponent(key)}`);
}

export interface PackCallbacks {
    onProgress?: ((manifest: PackManifest) => void) | undefined;
    isCancelled?: (() => boolean) | undefined;
}

/** Pack one article: body text plus up to PACK_MAX_IMAGES images. Returns
 *  body bytes, or null when the body could not be read (counts as failed). */
async function packArticle(
    cache: Cache,
    snapshot: SavedArticleSnapshot,
    fetchBody: (articleId: string) => Promise<string | null>,
): Promise<{ bytes: number; imageBytes: number; images: number } | null> {
    const body = await packBodyText(snapshot, fetchBody);
    if (!body) return null;
    const bytes = new TextEncoder().encode(body).length;
    await cache.put(packRequestUrl(packBodyKey(snapshot.id)), new Response(body));
    let images = 0;
    let imageBytes = 0;
    try {
        const doc = new DOMParser().parseFromString(body, 'text/html');
        for (const [index, src] of collectPackImages(doc).entries()) {
            try {
                // no-cors keeps third-party pixels cacheable as opaque entries.
                // Opaque bodies read back as zero bytes, so they are bounded by
                // count and evicted with their article rather than by size.
                const res = await fetch(src, { mode: 'no-cors' });
                try {
                    imageBytes += (await res.clone().arrayBuffer()).byteLength;
                } catch {
                    // Opaque or otherwise unreadable: keep the entry, count it.
                }
                await cache.put(packRequestUrl(packImageKey(snapshot.id, index)), res);
                images += 1;
            } catch {
                // One bad image must not fail the article.
            }
        }
    } catch {
        // Unparseable markup still leaves the packed body.
    }
    return { bytes, imageBytes, images };
}

async function evictOverCap(cache: Cache, manifest: PackManifest): Promise<PackManifest> {
    const sizes = Object.entries(manifest.items).map(([id, entry]) => ({
        id,
        bytes: entry.bytes,
        imageBytes: entry.imageBytes,
        packedAt: entry.packedAt,
    }));
    const evicted = selectEvictions(sizes, manifest.capBytes);
    for (const id of evicted) {
        const entry = manifest.items[id];
        const urls = [packBodyKey(id)];
        const images = entry?.images ?? 0;
        for (let index = 0; index < images; index += 1) urls.push(packImageKey(id, index));
        await Promise.all(urls.map(async (key) => cache.delete(packRequestUrl(key)).catch(() => false)));
        delete manifest.items[id];
    }
    return manifest;
}

export interface PackRunOptions extends PackCallbacks {
    fetchBody?: ((articleId: string) => Promise<string | null>) | undefined;
    openCache?: (() => Promise<Cache>) | undefined;
    now?: (() => number) | undefined;
}

/**
 * Pack the saved queue for offline reading. Runs article by article so the
 * UI stays responsive, persists progress per article for resume, and evicts
 * oldest-packed entries past the byte cap at the end. Safe to re-run: packed
 * articles are skipped and a cancelled run resumes where it stopped.
 */
export async function runOfflinePack(
    items: SavedArticleSnapshot[],
    options: PackRunOptions = {},
): Promise<PackManifest> {
    const fetchBody = options.fetchBody ?? fetchSavedArticleContent;
    const openCache = options.openCache ?? (() => caches.open(PACK_CACHE));
    const now = options.now ?? Date.now;
    const manifest = loadPackManifest();
    manifest.total = items.length;
    // Already-packed items count as done so a resume (or newly added items)
    // cannot finish with done < total while everything is packed.
    manifest.done = items.filter((item) => manifest.items[item.id] !== undefined).length;
    manifest.failed = [];
    manifest.running = true;
    savePackManifest(manifest);
    options.onProgress?.(manifest);
    const cache = await openCache();
    for (const snapshot of planPack(items, manifest)) {
        if (options.isCancelled?.() === true) break;
        try {
            const packed = await packArticle(cache, snapshot, fetchBody);
            if (!packed) {
                manifest.failed.push(snapshot.id);
            } else {
                manifest.items[snapshot.id] = { ...packed, packedAt: now() };
            }
        } catch {
            manifest.failed.push(snapshot.id);
        }
        manifest.done += 1;
        savePackManifest(manifest);
        options.onProgress?.({ ...manifest, items: { ...manifest.items } });
    }
    await evictOverCap(cache, manifest);
    manifest.running = false;
    savePackManifest(manifest);
    options.onProgress?.({ ...manifest, items: { ...manifest.items } });
    return manifest;
}

/**
 * Drop every packed blob and the manifest. Saved articles themselves stay.
 * The manifest goes first so a failed cache open cannot revive the pack on
 * reload; leftovers are found by key prefix instead of the manifest.
 */
export async function clearOfflinePack(openCache: () => Promise<Cache> = () => caches.open(PACK_CACHE)): Promise<void> {
    clearPackManifest();
    const cache = await openCache();
    const prefix = new URL(packRequestUrl('offline:'), globalThis.location.href).pathname;
    const deletions = (await cache.keys())
        .map((request) => new URL(request.url).pathname)
        .filter((pathname) => pathname.startsWith(prefix))
        .map((pathname) => cache.delete(pathname).catch(() => false));
    await Promise.all(deletions);
}
