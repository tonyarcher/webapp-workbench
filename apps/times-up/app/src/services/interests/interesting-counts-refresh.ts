import { fetchHome, invalidateHome, libraryKey, queryClient, type LibraryData } from '../../packages/data/query';
import { saveInterestingCount, loadInterestingCount } from './interesting-counts';
import {
    loadInterestingOrder,
    loadInterestingShadow,
    loadInterestingStrictness,
    orderedInterestingFolderIds,
} from './interesting-settings';
import { interestingWordMapOf } from '../../web-components/article-list/interesting/article-list-interesting';
import { invalidateStarredTitles, loadStarredTitles } from './interesting-starred';
import { selectInteresting } from './interesting-words';
import { filterMutedArticles, loadMuteRules, type FeedFolderLookup } from '../filters/mute-rules';
import type { Article } from '../../packages/core/types';

const MODEL_CHANGE_DELAY_MS = 800;
const DATA_CHANGE_DELAY_MS = 1200;
const VISIBILITY_DELAY_MS = 300;
const INITIAL_REFRESH_DELAY_MS = 600;

const DEBOUNCE_MS = 1_500;

let timer: number | null = null;
let running = false;
let queued = false;
let forceRefetch = false;
let started = false;
let refreshGen = 0;
let unsubscribeCache: (() => void) | null = null;

function libraryFolderIds(fallback: string[]): string[] {
    const lib = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    const ids = (lib?.folders ?? []).map((folder) => (folder as { id: string }).id);
    return ids.length ? ids : fallback;
}

function enabledFolderIds(): string[] {
    const shadow = loadInterestingShadow();
    const order = loadInterestingOrder();
    const lib = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    const folders = (lib?.folders ?? []).map((f) => ({ id: (f as { id: string }).id }));
    if (folders.length) return orderedInterestingFolderIds(shadow, folders, order);
    // Library not loaded yet: best effort over enabled shadow keys in stored order.
    const enabled = new Set(Object.keys(shadow).filter((id) => shadow[id] === true));
    const out: string[] = [];
    const seen = new Set<string>();
    for (const id of order) {
        if (!enabled.has(id) || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
    }
    for (const id of enabled) {
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(id);
    }
    return out;
}

/** Drop the aggregate so the next recompute sees fresh read flags. */
export function invalidateInterestingBatch(_folderId: string): void {
    void invalidateHome();
}

export function computeCount(
    folderId: string,
    articles: Article[],
    lookup: FeedFolderLookup,
    starred: ReadonlyArray<{ title: string }> = [],
): number {
    // The badge feeds the sidebar next to All, which counts unread articles.
    // Read rows may stay in the ranking pool (they keep the model warm), but
    // they must never make an Interesting badge exceed the All badge.
    const unread = articles.filter((a) => a.read === 0);
    const filtered = filterMutedArticles(unread, loadMuteRules(), lookup);
    const wordMap = interestingWordMapOf(filtered, starred);
    const strictness = loadInterestingStrictness(folderId);
    // The badge is the total the view can show, not the current page. Capping
    // at the page size made "Mark shown as read" look like it did nothing:
    // the next page refilled the badge to the same number.
    return selectInteresting(filtered, wordMap, strictness).length;
}

async function refreshNow(refetch: boolean): Promise<void> {
    if (running) {
        queued = true;
        forceRefetch = forceRefetch || refetch;
        return;
    }
    const gen = refreshGen;
    running = true;
    try {
        do {
            queued = false;
            const doRefetch = forceRefetch || refetch;
            forceRefetch = false;
            if (gen !== refreshGen) break;
            const ids = enabledFolderIds();
            if (!ids.length) break;
            if (doRefetch) await invalidateHome();
            if (gen !== refreshGen) break;
            const starred = await loadStarredTitles();
            if (gen !== refreshGen) break;
            const wordMap = interestingWordMapOf([], starred);
            const allFolderIds = libraryFolderIds(ids);
            // Strictness is per folder; one aggregate call per distinct value
            // keeps each folder's exact bar without a request per folder.
            const groups = new Map<number, string[]>();
            for (const id of ids)
                groups.set(loadInterestingStrictness(id), [...(groups.get(loadInterestingStrictness(id)) ?? []), id]);
            for (const [strictness, groupIds] of groups) {
                const group = new Set(groupIds);
                try {
                    const home = await fetchHome({
                        mode: 'interesting',
                        perFolder: 1,
                        candidateLimit: 200,
                        unreadOnly: true,
                        excludedFolderIds: allFolderIds.filter((id) => !group.has(id)),
                        wordMap,
                        strictness,
                    });
                    if (gen !== refreshGen) break;
                    const matched = new Map(home.sections.map((section) => [section.folderId, section.matched]));
                    for (const folderId of groupIds) {
                        const count = matched.get(folderId) ?? 0;
                        if (loadInterestingCount(folderId) !== count) saveInterestingCount(folderId, count);
                    }
                } catch {
                    // Best effort: keep the last badge on a failed aggregate.
                }
            }
        } while (queued && gen === refreshGen);
    } finally {
        if (gen === refreshGen) running = false;
    }
}

/** Run one counts pass now instead of waiting for the debounce. */
export async function refreshInterestingCounts(refetch = false): Promise<void> {
    await refreshNow(refetch);
}

function schedule(refetch: boolean, delay = DEBOUNCE_MS): void {
    if (refetch) forceRefetch = true;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
        timer = null;
        void refreshNow(forceRefetch);
    }, delay);
}

export function scheduleInterestingCountsRefresh(opts?: { refetch?: boolean; immediate?: boolean }): void {
    if (typeof window === 'undefined') return;
    const refetch = opts?.refetch === true;
    if (opts?.immediate) {
        if (timer !== null) {
            window.clearTimeout(timer);
            timer = null;
        }
        void refreshNow(refetch);
        return;
    }
    schedule(refetch);
}

function onLightModelChange() {
    // Word map/strictness/mute/shadow changed: recompute from cached batches.
    schedule(false, MODEL_CHANGE_DELAY_MS);
}

function onStarChange() {
    // A like changed the seed set, so the next pass must fetch it again.
    invalidateStarredTitles();
    schedule(false, MODEL_CHANGE_DELAY_MS);
}

function onDataChange() {
    // Feeds/articles/library likely changed: allow refetch (TTL still applies).
    schedule(true, DATA_CHANGE_DELAY_MS);
}

function onVisibility() {
    if (document.visibilityState === 'visible') schedule(false, VISIBILITY_DELAY_MS);
}

export function startInterestingCountsRefresh(): void {
    if (started || typeof window === 'undefined') return;
    started = true;
    window.addEventListener('article-starred', onStarChange);
    window.addEventListener('article-read', onDataChange);
    window.addEventListener('interesting-model-changed', onLightModelChange);
    window.addEventListener('interesting-settings-changed', onLightModelChange);
    window.addEventListener('mute-rules-changed', onLightModelChange);
    window.addEventListener('view-settings-changed', onLightModelChange);
    window.addEventListener('feeds-refreshed', onDataChange);
    window.addEventListener('share-settings-changed', onLightModelChange as EventListener);
    document.addEventListener('visibilitychange', onVisibility);
    unsubscribeCache = queryClient.getQueryCache().subscribe((event) => {
        if (event?.query?.queryKey?.[0] === libraryKey[0]) {
            // Library feeds/folders/counts changed; recompute (batches may still be fresh).
            schedule(false, MODEL_CHANGE_DELAY_MS);
        }
    });
    // Initial refresh soon after startup/library paint.
    schedule(false, INITIAL_REFRESH_DELAY_MS);
}

export function stopInterestingCountsRefresh(): void {
    if (!started || typeof window === 'undefined') return;
    started = false;
    refreshGen++;
    if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
    }
    unsubscribeCache?.();
    unsubscribeCache = null;
    running = false;
    queued = false;
    forceRefetch = false;
    window.removeEventListener('article-starred', onStarChange);
    window.removeEventListener('article-read', onDataChange);
    window.removeEventListener('interesting-model-changed', onLightModelChange);
    window.removeEventListener('interesting-settings-changed', onLightModelChange);
    window.removeEventListener('mute-rules-changed', onLightModelChange);
    window.removeEventListener('view-settings-changed', onLightModelChange);
    window.removeEventListener('feeds-refreshed', onDataChange);
    window.removeEventListener('share-settings-changed', onLightModelChange as EventListener);
    document.removeEventListener('visibilitychange', onVisibility);
}
