/**
 * Explicit feed sync: ask the server to fetch the feeds for the current view
 * and reload when they land. This no longer runs on a timer or on focus:
 * automatic refreshes re-rendered scrolling lists under the reader and made
 * images flicker. The manual Refresh buttons (and a background-sync wake via
 * triggerForegroundSync) own freshness now.
 */
import { libraryKey, markCountsChanging, queryClient, type LibraryData } from '../../packages/data/query';
import { RENDER_CLIENT_ENABLED, renderBrowserFeed } from '../rendering/render-client';
import { stashBackgroundToken } from './background-sync';
import { syncApi } from '../api';

const FIVE_MINUTES_MS = 300_000;
const COUNT_REFRESH_DELAY_MS = 20_000;

export const AUTO_SYNC_MS = FIVE_MINUTES_MS;
/** Returning to the tab forces a sync only after this long, so alt-tabbing is cheap. */
export const FOCUS_SYNC_GAP_MS = 60_000;

export interface AutoSyncState {
    hidden: boolean;
    focused: boolean;
    lastSyncAt: number;
    now: number;
    gapMs: number;
}

/** A sync is due only when the tab is visible, focused, and past the gap. */
export function autoSyncDue(state: AutoSyncState): boolean {
    if (state.hidden || !state.focused) return false;
    return state.now - state.lastSyncAt >= state.gapMs;
}

let started = false;
let timer: number | null = null;
let running = false;
let lastSyncAt = 0;
/** Bumped on every start/stop so a run from the previous account cannot win. */
let runGen = 0;
let feedIdsForView: (() => string[] | undefined) | null = null;

export function startForegroundSync(getFeedIds: () => string[] | undefined): void {
    if (started || typeof window === 'undefined') return;
    started = true;
    runGen++;
    feedIdsForView = getFeedIds;
    // No interval and no focus listener: starting only arms the explicit
    // trigger (manual Refresh paths and background-sync wakes).
}

/** A service-worker wake runs the same loop as the timer, under the tab's auth epoch. */
export function triggerForegroundSync(): void {
    if (started) void runSync();
}

export function stopForegroundSync(): void {
    if (!started || typeof window === 'undefined') return;
    started = false;
    runGen++;
    if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
    }
    window.removeEventListener('focus', onFocusOrVisibility);
    document.removeEventListener('visibilitychange', onFocusOrVisibility);
    feedIdsForView = null;
    running = false;
    lastSyncAt = 0;
}

function onFocusOrVisibility(): void {
    void runSync();
}

const BROWSER_SOURCE_KIND = 'browser';

/** Render every subscribed browser feed in this tab, then repaint the new badges. */
async function renderBrowserFeeds(gen: number): Promise<void> {
    const cached = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    const targets = (cached?.feeds ?? []).filter((feed) => feed.sourceKind === BROWSER_SOURCE_KIND);
    if (targets.length === 0) return;
    const controller = new AbortController();
    try {
        for (const feed of targets) {
            if (gen !== runGen || !started) return;
            try {
                await renderBrowserFeed(feed, controller.signal);
            } catch (error) {
                console.warn('Browser render skipped a feed', error);
            }
        }
    } finally {
        controller.abort();
    }
    if (gen !== runGen || !started) return;
    markCountsChanging();
    void queryClient.invalidateQueries({ queryKey: libraryKey });
}

async function runSync(): Promise<void> {
    if (!started || running) return;
    if (
        !autoSyncDue({
            hidden: document.hidden,
            focused: document.hasFocus(),
            lastSyncAt,
            now: Date.now(),
            gapMs: FOCUS_SYNC_GAP_MS,
        })
    ) {
        return;
    }
    running = true;
    const gen = runGen;
    try {
        const feedIds = feedIdsForView?.();
        await syncApi.request(feedIds ? { feedIds } : undefined);
        if (gen !== runGen || !started) return;
        // Automatic wakes refresh unread counts only. Reloading article/feed
        // data here repaints the list under the reader and floods the network;
        // manual Refresh owns visible article updates.
        markCountsChanging();
        void queryClient.invalidateQueries({ queryKey: libraryKey });
        if (gen === runGen && started) void stashBackgroundToken();
        // /sync queues ingestion; pick up new counts after the poller drains
        // without the old 5s feed-poll loop.
        await new Promise<void>((resolve) => {
            window.setTimeout(resolve, COUNT_REFRESH_DELAY_MS);
        });
        if (gen !== runGen || !started) return;
        void queryClient.invalidateQueries({ queryKey: libraryKey });
        if (RENDER_CLIENT_ENABLED) await renderBrowserFeeds(gen);
    } catch {
        // Quiet: a scheduled fetch must not toast at the reader every few minutes.
    } finally {
        // A stopped/restarted session owns a newer generation; leave its state alone.
        if (gen === runGen) {
            running = false;
            lastSyncAt = Date.now();
        }
    }
}
