import { getScopedItem, setScopedItem, removeScopedItem } from '../account-scope';
import { savedApi } from '../api/boards/api-saved';
import type { SavedArticleSnapshot } from '../../packages/core/types';

/** Offline pack for the saved-for-later queue: bodies plus images, cached on
 *  device so the queue reads fully in plane mode. Playback stays live
 *  text-to-speech, so there are no audio files to pack. Bodies and images
 *  live in one Cache Storage cache; this manifest (small JSON in scoped
 *  local storage) tracks per-article state for progress, resume, and
 *  eviction. Eviction is oldest-packed-first under a fixed byte cap. */
export const PACK_CACHE = 'times-up-offline-pack';
export const PACK_MANIFEST_KEY = 'times-up:offline-pack';
export const PACK_DEFAULT_CAP_BYTES = 300_000_000;
export const PACK_MAX_IMAGES = 10;

export interface PackedEntry {
    /** Article body bytes plus every measurably sized image. Opaque (no-cors)
     *  images report zero bytes; their count still bounds and evicts them. */
    bytes: number;
    imageBytes: number;
    images: number;
    packedAt: number;
}

export interface PackManifest {
    capBytes: number;
    done: number;
    total: number;
    running: boolean;
    failed: string[];
    items: Record<string, PackedEntry>;
}

export function emptyManifest(capBytes: number = PACK_DEFAULT_CAP_BYTES): PackManifest {
    return { capBytes, done: 0, total: 0, running: false, failed: [], items: {} };
}

export function loadPackManifest(): PackManifest {
    try {
        const raw = getScopedItem(PACK_MANIFEST_KEY);
        if (!raw) return emptyManifest();
        const parsed = JSON.parse(raw) as Partial<PackManifest>;
        if (typeof parsed !== 'object' || parsed === null) return emptyManifest();
        return {
            capBytes:
                typeof parsed.capBytes === 'number' && parsed.capBytes > 0 ? parsed.capBytes : PACK_DEFAULT_CAP_BYTES,
            done: typeof parsed.done === 'number' ? parsed.done : 0,
            total: typeof parsed.total === 'number' ? parsed.total : 0,
            running: parsed.running === true,
            failed: Array.isArray(parsed.failed)
                ? parsed.failed.filter((id): id is string => typeof id === 'string')
                : [],
            items:
                parsed.items && typeof parsed.items === 'object' ? (parsed.items as Record<string, PackedEntry>) : {},
        };
    } catch {
        return emptyManifest();
    }
}

export function savePackManifest(manifest: PackManifest): void {
    try {
        setScopedItem(PACK_MANIFEST_KEY, JSON.stringify(manifest));
    } catch {
        // Storage unavailable; the pack just won't resume after reload.
    }
}

export function clearPackManifest(): void {
    try {
        removeScopedItem(PACK_MANIFEST_KEY);
    } catch {
        // Already gone or storage unavailable.
    }
}

/** Packed articles are skipped, so a pack resumes where it stopped. */
export function planPack(items: SavedArticleSnapshot[], manifest: PackManifest): SavedArticleSnapshot[] {
    return items.filter((item) => manifest.items[item.id] === undefined);
}

/** Oldest-packed entries first, until the over-cap bytes are covered. */
export function selectEvictions(
    items: ReadonlyArray<{ id: string; bytes: number; imageBytes?: number | undefined; packedAt: number }>,
    capBytes: number,
): string[] {
    const total = items.reduce((sum, item) => sum + Math.max(0, item.bytes) + Math.max(0, item.imageBytes ?? 0), 0);
    let over = total - capBytes;
    if (over <= 0) return [];
    return [...items]
        .sort((a, b) => a.packedAt - b.packedAt || (a.id < b.id ? -1 : 1))
        .filter((item) => {
            if (over <= 0) return false;
            over -= Math.max(0, item.bytes) + Math.max(0, item.imageBytes ?? 0);
            return true;
        })
        .map((item) => item.id);
}

export function packProgress(done: number, total: number): number {
    if (total <= 0) return 0;
    return Math.min(1, Math.max(0, done / total));
}

export function packStatusLine(done: number, total: number, failed: number): string {
    if (total === 0) return 'Nothing to pack.';
    const base = `Packed ${done} of ${total}.`;
    return failed > 0 ? `${base} ${failed} failed.` : base;
}

/** Image URLs worth caching: http(s) only, data/blob left out. */
export function collectPackImages(doc: Document, limit: number = PACK_MAX_IMAGES): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const img of Array.from(doc.querySelectorAll('img'))) {
        const src = img.getAttribute('src')?.trim() ?? '';
        if (!src || seen.has(src)) continue;
        if (!src.startsWith('http://') && !src.startsWith('https://')) continue;
        seen.add(src);
        out.push(src);
        if (out.length >= limit) break;
    }
    return out;
}

export function packBodyKey(articleId: string): string {
    return `offline:body:${articleId}`;
}

export function packImageKey(articleId: string, index: number): string {
    return `offline:image:${articleId}:${index}`;
}

/** Snapshot body text, resolving through the lazy server copy when needed. */
export async function packBodyText(
    snapshot: SavedArticleSnapshot,
    fetchBody: (articleId: string) => Promise<string | null> = (articleId) => savedApi.content(articleId),
): Promise<string | null> {
    if (snapshot.content) return snapshot.content;
    if (snapshot.articleId) return fetchBody(snapshot.articleId);
    return null;
}
