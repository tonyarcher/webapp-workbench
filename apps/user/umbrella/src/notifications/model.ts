/**
 * Pure notification model for the gateway umbrella bell: types, bounds, and
 * formatting shared by the DOM component and the Node smoke tests.
 */

export interface NotificationEntry {
    id: string;
    title: string;
    body?: string;
    /** Epoch milliseconds; omitted entries skip the time line. */
    timestamp?: number;
    unread?: boolean;
    /** Optional per-entry action, called after the host open callback. */
    onOpen?: () => void;
}

export interface NotificationsHost {
    items?: readonly NotificationEntry[];
    loading?: boolean;
    error?: string | null;
    emptyText?: string;
    onMarkAllRead?: () => void;
    onOpenItem?: (item: NotificationEntry) => void;
    onViewAll?: () => void;
    viewAllLabel?: string;
}

/** Facebook's own cap: past this the badge reads "99+". */
export const MAX_BADGE_COUNT = 99;
/** Bound the panel DOM; hosts with more items expose the rest via "View all". */
export const MAX_VISIBLE_NOTIFICATIONS = 20;
export const DEFAULT_EMPTY_TEXT = 'No notifications yet.';
export const DEFAULT_VIEW_ALL_LABEL = 'View all notifications';

const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const DAYS_PER_WEEK = 7;

/** Keep valid, unique entries in host order. Malformed input yields an empty list. */
export function normalizeNotifications(items: readonly NotificationEntry[] | null | undefined): NotificationEntry[] {
    const normalized: NotificationEntry[] = [];
    if (!Array.isArray(items)) return normalized;
    const seen = new Set<string>();
    for (const item of items) {
        if (typeof item.id !== 'string' || item.id.length === 0) continue;
        if (typeof item.title !== 'string' || item.title.trim().length === 0) continue;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        normalized.push(item);
    }
    return normalized;
}

/** Bounded slice for the panel list. */
export function visibleNotifications(items: readonly NotificationEntry[] | null | undefined): NotificationEntry[] {
    const normalized = normalizeNotifications(items);
    const visible = normalized.slice(0, MAX_VISIBLE_NOTIFICATIONS);
    return visible;
}

/** Count unread entries after deduplication. */
export function unreadNotificationCount(items: readonly NotificationEntry[] | null | undefined): number {
    let count = 0;
    for (const item of normalizeNotifications(items)) {
        if (item.unread === true) count += 1;
    }
    return count;
}

/** Badge text for a count; empty means hide the badge. */
export function formatBadgeCount(count: number): string {
    if (!Number.isFinite(count) || count <= 0) return '';
    if (count > MAX_BADGE_COUNT) return MAX_BADGE_COUNT + '+';
    return String(Math.trunc(count));
}

/** Accessible name for the bell trigger, including the unread count. */
export function notificationAriaLabel(unreadCount: number): string {
    const badge = formatBadgeCount(unreadCount);
    if (badge.length === 0) return 'Notifications';
    return 'Notifications (' + badge + ' unread)';
}

function padTwoDigits(value: number): string {
    return String(value).padStart(2, '0');
}

/** Short relative age, falling back to a UTC calendar date after a week. */
export function formatNotificationTime(timestamp: number, now: number = Date.now()): string {
    if (!Number.isFinite(timestamp)) return '';
    const elapsedSeconds = Math.max(0, Math.floor((now - timestamp) / MILLISECONDS_PER_SECOND));
    if (elapsedSeconds < SECONDS_PER_MINUTE) return 'just now';
    const minutes = Math.floor(elapsedSeconds / SECONDS_PER_MINUTE);
    if (minutes < MINUTES_PER_HOUR) return minutes + 'm ago';
    const hours = Math.floor(minutes / MINUTES_PER_HOUR);
    if (hours < HOURS_PER_DAY) return hours + 'h ago';
    const days = Math.floor(hours / HOURS_PER_DAY);
    if (days < DAYS_PER_WEEK) return days + 'd ago';
    const date = new Date(timestamp);
    const year = date.getUTCFullYear();
    const month = padTwoDigits(date.getUTCMonth() + 1);
    const day = padTwoDigits(date.getUTCDate());
    const formatted = year + '-' + month + '-' + day;
    return formatted;
}
