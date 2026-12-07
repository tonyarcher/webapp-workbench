// Notification permission onboarding (S2).
//
// The browser only lets a page ask for notification permission from a user
// gesture, and a denial is sticky. So nothing in this module runs on import:
// the settings panel reads the current state, and the reader presses a button
// to ask. The panel around that button is the explanation the prompt needs.
//
// Notifications never carry article text, titles, URLs, tokens, or user ids.
// This module shows one generic test notification; the alert and briefing
// payloads stay with the slices that select them.

import { getScopedItem, setScopedItem } from '../account-scope';
import { scheduleSettingsPush } from './settings-push';

export const NOTIFICATIONS_ENABLED_KEY = 'times-up:notifications-enabled';

export type NotificationState = 'unsupported' | 'default' | 'granted' | 'denied';

/** The slice of the Notification API this module uses, so tests can stand in. */
interface NotificationApi {
    permission: NotificationPermission;
    requestPermission(): Promise<NotificationPermission>;
    new (title: string, options?: NotificationOptions): unknown;
}

function notificationApi(): NotificationApi | null {
    const api = (globalThis as unknown as { Notification?: NotificationApi }).Notification;
    return typeof api === 'function' ? api : null;
}

export function notificationsSupported(): boolean {
    return notificationApi() !== null;
}

/** The live browser state. `unsupported` is ours; the rest are the API's. */
export function notificationState(): NotificationState {
    const api = notificationApi();
    return api ? api.permission : 'unsupported';
}

/**
 * Ask the browser. Call this only from a click handler: a request without a
 * gesture is ignored or auto-denied, and the denial is permanent for the site.
 * An existing grant or denial returns without a second prompt.
 */
export async function requestNotificationPermission(): Promise<NotificationState> {
    const api = notificationApi();
    if (!api) return 'unsupported';
    if (api.permission === 'granted' || api.permission === 'denied') return api.permission;
    try {
        return await api.requestPermission();
    } catch {
        return notificationState();
    }
}

/** Prefer the service worker when one is registered; some mobile browsers
 *  reject the page constructor outright. Falls back to the page API. */
async function serviceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return null;
    try {
        return (await navigator.serviceWorker.getRegistration()) ?? null;
    } catch {
        return null;
    }
}

/** Actions declared on every notification the worker shows. The worker handles
 *  them in `notificationclick`; a browser without action support ignores them. */
const NOTIFICATION_ACTIONS: { action: string; title: string }[] = [
    { action: 'open', title: 'Open' },
    { action: 'dismiss', title: 'Dismiss' },
];

/** `actions` is in the Notifications spec but absent from this DOM lib's type. */
interface NotificationWithOptions extends NotificationOptions {
    actions?: { action: string; title: string }[];
}

/**
 * Show one notification through the service worker when one is registered, and
 * through the page constructor otherwise. Returns false when the browser has
 * not granted permission or refused to display it.
 */
function notificationIconUrl(): string {
    try {
        return `${import.meta.env.BASE_URL}icon-192.png`;
    } catch {
        return 'icon-192.png';
    }
}

export async function showNotification(title: string, options: NotificationOptions): Promise<boolean> {
    const api = notificationApi();
    if (!api || api.permission !== 'granted') return false;
    const withIcon: NotificationOptions = {
        icon: notificationIconUrl(),
        badge: notificationIconUrl(),
        ...options,
    };
    const registration = await serviceWorkerRegistration();
    if (registration) {
        try {
            const opts: NotificationWithOptions = {
                ...withIcon,
                actions: (options as NotificationWithOptions).actions ?? NOTIFICATION_ACTIONS,
            };
            await registration.showNotification(title, opts as NotificationOptions);
            return true;
        } catch {
            // Fall through to the page constructor.
        }
    }
    try {
        new api(title, withIcon);
        return true;
    } catch {
        return false;
    }
}

/**
 * Master switch (account-level, synced): when off, neither the open-tab
 * pollers nor the server dispatcher may notify. Defaults on; only an
 * explicit stored 'false' turns it off.
 */
export function loadNotificationsEnabled(): boolean {
    try {
        return getScopedItem(NOTIFICATIONS_ENABLED_KEY) !== 'false';
    } catch {
        return true;
    }
}

export function saveNotificationsEnabled(enabled: boolean): void {
    try {
        setScopedItem(NOTIFICATIONS_ENABLED_KEY, enabled ? 'true' : 'false');
    } catch {
        // storage unavailable; the switch just will not persist
    }
    scheduleSettingsPush();
}

/**
 * Show one generic test notification. The panel reports a refusal plainly.
 */
export async function showTestNotification(): Promise<boolean> {
    return showNotification('Times Up', {
        body: 'Test notification. Notifications are working.',
        tag: 'times-up-test',
    });
}
