// Cluster-break alerts (F1).
//
// Big multi-feed stories surface as breaking clusters: the topic rebuild
// already measures spread (memberCount) and burst (growthRate = last-24h
// share), so this module is only the selection and delivery half. It runs on
// a timer while the app is open, next to the keyword-alert poller, and
// notifies when a cluster turns breaking or keeps growing while the tab is
// in the background. Quiet hours defer without advancing the baseline.
//
// The payload carries a label, a count, and the app's own `/alerts` route.
// It never carries a title, URL, token, or user id: the reader opens the
// rows in the app to see what broke.
//
// Thresholds were calibrated against the prod top-100 clusters: only a
// handful reach 5+ members, and fresh bursts sit at growth 1.0 while stale
// giants decay toward 0. Both bars keep evergreen giants quiet.

import { scopedAccountKey } from './account-scope';
import { alertNotificationGate, showAlertNotification, type AlertNotificationPayload } from './alert-notifications';
import { fetchTopClusters } from './api-clusters';
import { safeLocalStorage } from './local-storage';
import { loadNotificationsEnabled, notificationState, type NotificationState } from './notifications';
import { isQuietAt, loadQuietHours, minutesOfDay, type QuietHours } from './quiet-hours';

const FIVE_MINUTES_MS = 300_000;

export const CLUSTER_SNAPSHOT_KEY = 'times-up:cluster-alerts';

/** Account-scoped snapshot key. Falls back to the base key where no account exists (tests, signed-out). */
function snapshotKey(): string {
    try {
        return scopedAccountKey(CLUSTER_SNAPSHOT_KEY);
    } catch {
        return CLUSTER_SNAPSHOT_KEY;
    }
}
export const CLUSTER_NOTIFICATION_TAG = 'times-up-cluster-alerts';
export const CLUSTER_CHECK_MS = FIVE_MINUTES_MS;
export const CLUSTER_FETCH_LIMIT = 100;

/** A breaking story spans this many feeds. Calibrated: ~8 of prod top-100 reach it. */
export const BREAKING_MIN_MEMBERS = 5;
/** A breaking story is still bursting. Fresh clusters sit at 1.0; stale giants decay toward 0. */
export const BREAKING_MIN_GROWTH = 0.25;

/** Member count per breaking cluster id. Counts only, never member ids. */
export type ClusterAlertCounts = Record<string, number>;

export interface ClusterLike {
    id: string;
    memberCount: number;
    growthRate: number;
}

export function isBreakingCluster(cluster: ClusterLike): boolean {
    return cluster.memberCount >= BREAKING_MIN_MEMBERS && cluster.growthRate >= BREAKING_MIN_GROWTH;
}

export function breakingClusters<T extends ClusterLike>(clusters: ReadonlyArray<T>): T[] {
    return clusters.filter(isBreakingCluster);
}

function validCount(value: unknown): number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

export function parseClusterSnapshot(raw: string | null): ClusterAlertCounts {
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown> | null;
        if (!parsed || typeof parsed !== 'object') return {};
        const counts: ClusterAlertCounts = {};
        for (const [id, value] of Object.entries(parsed)) {
            const count = validCount(value);
            if (id && count > 0) counts[id] = count;
        }
        return counts;
    } catch {
        return {};
    }
}

export function loadClusterSnapshot(storage?: Storage | null): ClusterAlertCounts {
    const store = storage === undefined ? safeLocalStorage() : storage;
    if (!store) return {};
    try {
        return parseClusterSnapshot(store.getItem(snapshotKey()));
    } catch {
        return {};
    }
}

export function saveClusterSnapshot(counts: ClusterAlertCounts, storage?: Storage | null): void {
    const store = storage === undefined ? safeLocalStorage() : storage;
    if (!store) return;
    try {
        store.setItem(snapshotKey(), JSON.stringify(counts));
    } catch {
        // A full or blocked store only costs a duplicate notice next check.
    }
}

export function clearClusterSnapshot(storage?: Storage | null): void {
    const store = storage === undefined ? safeLocalStorage() : storage;
    if (!store) return;
    try {
        store.removeItem(snapshotKey());
    } catch {
        // Nothing to clear if the store refuses.
    }
}

export function clusterAlertCounts(clusters: ReadonlyArray<ClusterLike>): ClusterAlertCounts {
    const counts: ClusterAlertCounts = {};
    for (const cluster of clusters) counts[cluster.id] = cluster.memberCount;
    return counts;
}

/** New members since the last check across breaking clusters. A shrink never offsets growth. */
export function newClusterAlerts(previous: ClusterAlertCounts, current: ClusterAlertCounts): number {
    let total = 0;
    for (const [id, count] of Object.entries(current)) {
        total += Math.max(0, count - (previous[id] ?? 0));
    }
    return total;
}

export function buildClusterNotification(count: number): AlertNotificationPayload {
    const body = count === 1 ? '1 breaking story is developing.' : count + ' breaking-story updates.';
    return {
        title: 'Times Up breaking',
        body,
        tag: CLUSTER_NOTIFICATION_TAG,
        data: { route: '/alerts' },
    };
}

export type ClusterCheckResult = 'shown' | 'no-new-hits' | 'focused' | 'quiet' | 'blocked' | 'unsupported' | 'failed';

export interface ClusterCheckDeps {
    fetchClusters?: () => Promise<ReadonlyArray<ClusterLike>>;
    show?: (payload: AlertNotificationPayload) => Promise<boolean>;
    storage?: Storage | null;
    now?: Date;
    hidden?: boolean;
    permission?: NotificationState;
    quietHours?: QuietHours;
    enabled?: boolean;
}

export async function runClusterAlertCheck(deps: ClusterCheckDeps): Promise<ClusterCheckResult> {
    const storage = deps.storage === undefined ? safeLocalStorage() : deps.storage;
    const permission = deps.permission ?? notificationState();
    const hidden = deps.hidden ?? (typeof document !== 'undefined' && document.hidden);
    const prefs = deps.quietHours ?? loadQuietHours(storage);
    const gate = alertNotificationGate({
        permission,
        hidden,
        quiet: isQuietAt(minutesOfDay(deps.now ?? new Date()), prefs),
        enabled: deps.enabled ?? loadNotificationsEnabled(),
    });
    if (gate === 'unsupported' || gate === 'blocked' || gate === 'quiet') return gate;

    const fetchClusters = deps.fetchClusters ?? (() => fetchTopClusters(CLUSTER_FETCH_LIMIT));
    const show = deps.show ?? showAlertNotification;
    let clusters: ReadonlyArray<ClusterLike>;
    try {
        clusters = await fetchClusters();
    } catch {
        return 'failed';
    }
    const current = clusterAlertCounts(breakingClusters(clusters));
    if (gate === 'focused') {
        saveClusterSnapshot(current, storage);
        return 'focused';
    }
    const fresh = newClusterAlerts(loadClusterSnapshot(storage), current);
    if (fresh <= 0) {
        saveClusterSnapshot(current, storage);
        return 'no-new-hits';
    }
    const shown = await show(buildClusterNotification(fresh));
    if (shown) saveClusterSnapshot(current, storage);
    return shown ? 'shown' : 'failed';
}

let started = false;
let timer: number | null = null;
let checking = false;

function checkClusterAlerts(): void {
    if (checking) return;
    checking = true;
    void runClusterAlertCheck({}).finally(() => {
        checking = false;
    });
}

/** Leaving the tab is the moment a burst found while reading is worth announcing. */
function onVisibilityChange(): void {
    if (typeof document !== 'undefined' && document.hidden) checkClusterAlerts();
}

export function startClusterAlerts(): void {
    if (started || typeof window === 'undefined') return;
    started = true;
    timer = window.setInterval(checkClusterAlerts, CLUSTER_CHECK_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
    checkClusterAlerts();
}

export function stopClusterAlerts(): void {
    if (!started) return;
    started = false;
    if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
    }
    document.removeEventListener('visibilitychange', onVisibilityChange);
}
