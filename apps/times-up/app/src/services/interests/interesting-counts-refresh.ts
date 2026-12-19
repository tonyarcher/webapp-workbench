import { libraryKey, queryClient, type LibraryData } from '../../packages/data/query';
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
import { currentTopicSignals, loadTopicSignals, type TopicSignal } from './topics/topic-signals';
import { filterMutedArticles, loadMuteRules, type FeedFolderLookup } from '../filters/mute-rules';
import type { Article, Feed } from '../../packages/core/types';
import { articlesApi } from '../api';

const MODEL_CHANGE_DELAY_MS = 800;
const DATA_CHANGE_DELAY_MS = 1200;
const VISIBILITY_DELAY_MS = 300;
const INITIAL_REFRESH_DELAY_MS = 600;

interface InterestingViewSettings {
    unreadOnly: boolean;
}

interface BatchEntry {
    at: number;
    articles: Article[];
    unreadOnly: boolean;
}

const BATCH_TTL_MS = 45_000;
const DEBOUNCE_MS = 1_500;
const CONCURRENCY = 2;

const batchCache = new Map<string, BatchEntry>();
let timer: number | null = null;
let running = false;
let queued = false;
let forceRefetch = false;
let started = false;
let refreshGen = 0;
let unsubscribeCache: (() => void) | null = null;

function feedLookup(): FeedFolderLookup {
    const lib = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    const feeds = lib?.feeds ?? [];
    const out: Record<string, readonly string[]> = {};
    for (const feed of feeds as Feed[]) out[feed.id] = feed.folderIds;
    return out;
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

function interestingViewSettings(): InterestingViewSettings {
    // Interesting shows unread articles only; read rows still feed the word
    // map from likes, but they never appear in the view.
    return { unreadOnly: true };
}

async function fetchBatch(folderId: string, unreadOnly: boolean): Promise<Article[]> {
    const res = await articlesApi.page({
        scope: `folder:${folderId}`,
        sort: 'newest',
        limit: 200,
        unreadOnly,
    });
    return res.items;
}

async function getBatch(folderId: string, refetch: boolean): Promise<Article[]> {
    const unreadOnly = interestingViewSettings().unreadOnly;
    // Honor the TTL: read-state writes schedule a refetch (onDataChange),
    // so a pass that only recomputes counts reuses batches younger than TTL
    // instead of refetching every folder on every event.
    const mustRefetch = refetch;
    const now = Date.now();
    const cached = batchCache.get(folderId);
    if (!mustRefetch && cached && cached.unreadOnly === unreadOnly && now - cached.at < BATCH_TTL_MS)
        return cached.articles;
    const articles = await fetchBatch(folderId, unreadOnly);
    batchCache.set(folderId, { at: Date.now(), articles, unreadOnly });
    return articles;
}

/** Drop a folder's batch so the next recompute sees fresh read flags. */
export function invalidateInterestingBatch(folderId: string): void {
    batchCache.delete(folderId);
}

export function computeCount(
    folderId: string,
    articles: Article[],
    lookup: FeedFolderLookup,
    starred: ReadonlyArray<{ title: string }> = [],
    topicSignals: TopicSignal[] = currentTopicSignals(),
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
    return selectInteresting(filtered, wordMap, strictness, topicSignals).length;
}

async function runPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
    let i = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (i < items.length) {
            const idx = i++;
            const item = items[idx];
            if (item !== undefined) await fn(item);
        }
    });
    await Promise.all(workers);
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
            const lookup = feedLookup();
            // One likes fetch and one topic-signal fetch per pass.
            const [starred, topicSignals] = await Promise.all([
                loadStarredTitles(),
                loadTopicSignals().catch(() => currentTopicSignals()),
            ]);
            if (gen !== refreshGen) break;
            await runPool(ids, CONCURRENCY, async (folderId) => {
                try {
                    if (gen !== refreshGen) return;
                    const batch = await getBatch(folderId, doRefetch);
                    if (gen !== refreshGen) return;
                    const count = computeCount(folderId, batch, lookup, starred, topicSignals);
                    if (gen !== refreshGen) return;
                    if (loadInterestingCount(folderId) !== count) saveInterestingCount(folderId, count);
                } catch {
                    // best effort: keep stale count
                }
            });
        } while (queued && gen === refreshGen);
    } finally {
        if (gen === refreshGen) running = false;
    }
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
    batchCache.clear();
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
