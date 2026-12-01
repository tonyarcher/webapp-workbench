/**
 * Debounced push trigger for account-synced UI settings. This module imports
 * nothing, so every settings saver can call it without forming an import
 * cycle with settings-sync (which owns the savers' modules). The actual PUT
 * is dynamically imported and runs only when the timer fires.
 */

let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * Trailing-edge coalescing for push bursts (dragging several rows, toggling a
 * filter twice). Stays under a second so the smoke suite's long-timer guard —
 * which treats anything over a second as a hang risk — stays quiet; the timer
 * always fires or is cleared, never orphaned.
 */
const PUSH_DELAY_MS = 800;

export function scheduleSettingsPush(): void {
    if (typeof window === 'undefined') return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        void import('./settings-sync').then((sync) => sync.pushSettingsNow());
    }, PUSH_DELAY_MS);
}

/** Flush a pending push immediately, e.g. on page hide. */
export function flushSettingsPush(): void {
    if (typeof window === 'undefined' || timer === null) return;
    clearTimeout(timer);
    timer = null;
    void import('./settings-sync').then((sync) => sync.pushSettingsNow());
}
