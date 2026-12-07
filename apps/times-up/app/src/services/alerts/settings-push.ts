/**
 * Debounced push trigger for account-synced UI settings. The actual PUT is
 * dynamically imported and runs only when the timer fires, so settings savers
 * can call this without forming an import cycle with settings-sync.
 */

import { getScopedItem, removeScopedItem, setScopedItem } from '../account-scope';

let timer: ReturnType<typeof setTimeout> | null = null;
let dirtyGeneration = 0;
let syncedGeneration = 0;
let suppress = 0;

const DIRTY_KEY = 'times-up:settings-dirty';

/**
 * Trailing-edge coalescing for push bursts (dragging several rows, toggling a
 * filter twice). Stays under a second so the smoke suite's long-timer guard —
 * which treats anything over a second as a hang risk — stays quiet; the timer
 * always fires or is cleared, never orphaned.
 */
const PUSH_DELAY_MS = 800;

function readDirtyMarker(): boolean {
    try {
        return getScopedItem(DIRTY_KEY) === '1';
    } catch {
        return false;
    }
}

function writeDirtyMarker(on: boolean): void {
    try {
        if (on) setScopedItem(DIRTY_KEY, '1');
        else removeScopedItem(DIRTY_KEY);
    } catch {
        // storage unavailable; in-memory guard still applies for this session
    }
}

/** Monotonic marker for local settings changes, so a stale pull can be ignored. */
export function settingsGeneration(): number {
    return dirtyGeneration;
}

/** True while a local change has not been confirmed pushed to the server. */
export function hasUnsyncedSettingsChange(): boolean {
    return dirtyGeneration !== syncedGeneration || readDirtyMarker();
}

/** Mark the latest observed local generation as successfully pushed. */
export function markSettingsSynced(generation: number): void {
    if (generation === dirtyGeneration) {
        syncedGeneration = dirtyGeneration;
        writeDirtyMarker(false);
    }
    // Older in-flight success or stale account: keep current dirty state.
}

export function hasPendingSettingsPush(): boolean {
    return timer !== null;
}

/** Apply server state without turning it back into a local "change" to push. */
export function withSettingsPushSuppressed<T>(fn: () => T): T {
    suppress++;
    try {
        return fn();
    } finally {
        suppress--;
    }
}

export function scheduleSettingsPush(): void {
    if (typeof window === 'undefined' || suppress > 0) return;
    dirtyGeneration++;
    writeDirtyMarker(true);
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        void import('../syncing/settings-sync').then((sync) => sync.pushSettingsNow());
    }, PUSH_DELAY_MS);
}

/** Flush a pending push immediately, e.g. on page hide. */
export function flushSettingsPush(): void {
    if (typeof window === 'undefined' || timer === null) return;
    clearTimeout(timer);
    timer = null;
    void import('../syncing/settings-sync').then((sync) => sync.pushSettingsNow());
}

/** Drop a pending push timer without sending. Test-only cleanup. */
export function cancelSettingsPush(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
}

/** Reset in-memory push state on account switch. Persisted per-account marker stays. */
export function resetSettingsPushState(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    dirtyGeneration = 0;
    syncedGeneration = 0;
}

/** Clear the persisted unsynced marker (used on sign-out/account removal). */
export function clearSettingsDirtyMarker(): void {
    resetSettingsPushState();
    writeDirtyMarker(false);
}
