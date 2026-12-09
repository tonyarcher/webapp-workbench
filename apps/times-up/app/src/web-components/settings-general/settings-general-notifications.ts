import {
    disableWebPush as disablePushSubscription,
    enableWebPush as enablePushSubscription,
    hasWebPushSubscription,
    sendServerTestPush,
} from '../../services/alerts/web-push';
import {
    notificationState as readNotificationState,
    requestNotificationPermission,
    showTestNotification,
} from '../../services/alerts/notifications';

/** Element surface the async notification actions read and write. */
export interface PushPanelHost {
    isConnected: boolean;
    notificationState: NotificationState;
    notificationStatus: string;
    notificationStatusError: boolean;
    webPushSubscribed: boolean;
}

import type { NotificationState } from '../../services/alerts/notifications';
import { installAvailable, isInstalled, promptInstall } from '../../services/platform/pwa-install';
import { formatMinute, parseTimeValue, saveQuietHours, type QuietHours } from '../../services/alerts/quiet-hours';
import { saveBriefingSchedule } from '../../services/brief/briefing-schedule';
import { refreshAppBadge, saveBadgeEnabled } from '../../services/alerts/app-badge';
import { saveNotificationsEnabled } from '../../services/alerts/notifications';
import { flushUsageNow, saveUsageEnabled } from '../../services/storage/usage';
import type { BriefingSchedule } from '../../services/brief/briefing-schedule';
import { button, checkboxField, el, hint, section, setFocusKey, statusLine, timeField } from './settings-general-dom';

/** What the notifications section needs from the panel element. */
export interface SettingsGeneralNotificationsHost {
    notificationState: NotificationState;
    notificationStatus: string;
    notificationStatusError: boolean;
    quietHours: QuietHours;
    briefingSchedule: BriefingSchedule;
    badgeEnabled: boolean;
    notificationsEnabled: boolean;
    webPushSubscribed: boolean;
    requestNotifications: () => void;
    enableWebPush: () => void;
    disableWebPush: () => void;
    sendTest: () => void;
    refreshNotificationState: () => void;
    setQuietHours: (next: QuietHours) => void;
    setBriefingSchedule: (next: BriefingSchedule) => void;
    setBadgeEnabled: (enabled: boolean) => void;
    setNotificationsEnabled: (enabled: boolean) => void;
    installApp: () => void;
}

/**
 * The state explanation doubles as the "visible re-explanation" the browser
 * permission rules expect before a second ask. The action button is the only
 * way to trigger a prompt; mounting the panel never asks.
 */
const STATE_HINT: Record<NotificationState, string> = {
    unsupported: 'This browser does not support notifications. Alerts stay in the app.',
    default:
        'Times Up can notify you about alerts and briefings. The browser asks only when you press Enable, never on its own.',
    granted:
        'Alerts and briefings can reach you away from this tab. Turn Notifications off above to silence them on every device.',
    denied: "Notifications are blocked for this site. Allow them in your browser's site settings, then press Recheck.",
};

function actionFor(host: SettingsGeneralNotificationsHost): HTMLButtonElement | null {
    switch (host.notificationState) {
        case 'default':
            return button('btn primary', 'Enable notifications', host.requestNotifications);
        case 'granted':
            return button('btn', 'Send test notification', host.sendTest);
        case 'denied':
            return button('btn', 'Recheck permission', host.refreshNotificationState);
        default:
            return null;
    }
}

/**
 * The quiet-hours window is shared with F1 alerts and K4 briefings, so it sits
 * here rather than in each channel. Times are local to this device.
 */
function buildQuietHours(host: SettingsGeneralNotificationsHost): HTMLElement {
    const prefs = host.quietHours;
    const root = el('div', 'quiet-hours');
    root.append(checkboxField('Quiet hours', prefs.enabled, (enabled) => host.setQuietHours({ ...prefs, enabled })));
    if (prefs.enabled) {
        const times = el('div', 'view-defaults');
        times.append(
            timeField('From', formatMinute(prefs.startMinute), (value) => {
                const minute = parseTimeValue(value);
                if (minute !== null) host.setQuietHours({ ...prefs, startMinute: minute });
            }),
            timeField('To', formatMinute(prefs.endMinute), (value) => {
                const minute = parseTimeValue(value);
                if (minute !== null) host.setQuietHours({ ...prefs, endMinute: minute });
            }),
        );
        root.append(times);
    }
    root.append(hint("Quiet hours use this device's local time. Alerts and briefings wait until the window ends."));
    return root;
}

/**
 * K4 scheduled briefings. Off by default; the server builds the morning and
 * evening editions and pushes a count-only notification at these local times.
 * Quiet hours and the master switch still gate delivery.
 */
function buildBriefingSchedule(host: SettingsGeneralNotificationsHost): HTMLElement {
    const prefs = host.briefingSchedule;
    const root = el('div', 'briefing-schedule');
    root.append(
        checkboxField('Scheduled briefings', prefs.enabled, (enabled) =>
            host.setBriefingSchedule({ ...prefs, enabled }),
        ),
    );
    if (prefs.enabled) {
        const times = el('div', 'view-defaults');
        times.append(
            timeField('Morning briefing', formatMinute(prefs.morningMinute), (value) => {
                const minute = parseTimeValue(value);
                if (minute !== null) host.setBriefingSchedule({ ...prefs, morningMinute: minute });
            }),
            timeField('Evening briefing', formatMinute(prefs.eveningMinute), (value) => {
                const minute = parseTimeValue(value);
                if (minute !== null) host.setBriefingSchedule({ ...prefs, eveningMinute: minute });
            }),
        );
        root.append(times);
    }
    root.append(
        hint(
            `Briefings arrive as push notifications at these times (${prefs.zone}). Weekend mornings bring the longer weekend review.`,
        ),
    );
    return root;
}

/**
 * Server Web Push for this device. Enabling subscribes the browser and posts
 * the subscription to the reader's account; alerts and breaking clusters
 * then arrive even with no tab open.
 */
function buildWebPush(host: SettingsGeneralNotificationsHost): HTMLElement {
    const root = el('div', 'web-push');
    if (host.webPushSubscribed) {
        root.append(
            button('btn', 'Disable push on this device', host.disableWebPush),
            hint('This device receives alerts and breaking stories even when Times Up is closed.'),
        );
    } else {
        root.append(
            button('btn', 'Enable push on this device', host.enableWebPush),
            hint('Push goes through your browser push service to this device only.'),
        );
    }
    return root;
}

/** Install state and the count-only app-icon badge. */
function buildBrowserSurfaces(host: SettingsGeneralNotificationsHost): HTMLElement {
    const root = el('div', 'browser-surfaces');
    root.append(
        checkboxField('Show unread count on the app icon', host.badgeEnabled, (enabled) =>
            host.setBadgeEnabled(enabled),
        ),
        hint('Count only. Turn this off to clear the badge; it does not change browser notification permission.'),
    );
    const installed = isInstalled();
    if (installed) {
        root.append(hint('Times Up is installed as an app. Remove it from your browser or device app settings.'));
    } else if (installAvailable()) {
        const install = button('btn', 'Install Times Up', host.installApp);
        setFocusKey(install, 'button:install');
        root.append(install, hint('Install for a standalone window and offline launch. No store or account required.'));
    } else {
        root.append(hint('Install from your browser menu when available. Installed apps launch offline.'));
    }
    return root;
}

export function buildNotificationsSection(host: SettingsGeneralNotificationsHost): HTMLElement {
    const root = section('Browser surfaces');
    root.setAttribute('data-setting', 'notifications');
    root.append(
        checkboxField('Notifications', host.notificationsEnabled, (enabled) => host.setNotificationsEnabled(enabled)),
        hint(
            'Master switch for alerts and breaking stories on all your devices. Per-alert push toggles and quiet hours still apply on top.',
        ),
    );
    const action = actionFor(host);
    if (action) {
        // One stable key across the three states, so a repaint after the prompt
        // puts keyboard focus back on the same control instead of the body.
        setFocusKey(action, 'button:notifications');
        const actions = el('div', 'view-actions');
        actions.append(action);
        root.append(actions);
    }
    root.append(hint(STATE_HINT[host.notificationState]));
    if (host.notificationState !== 'unsupported') {
        root.append(
            hint(
                'Notification payloads carry a short label and a count. No article titles, bodies, or account details.',
            ),
        );
    }
    root.append(buildQuietHours(host));
    root.append(buildBriefingSchedule(host));
    if (host.notificationState === 'granted') root.append(buildWebPush(host));
    root.append(buildBrowserSurfaces(host));
    if (host.notificationStatus) root.append(statusLine(host.notificationStatus, host.notificationStatusError));
    return root;
}

export function refreshWebPushStateImpl(host: PushPanelHost, opRef: { current: number }): void {
    const op = ++opRef.current;
    void hasWebPushSubscription().then((subscribed) => {
        if (!host.isConnected || op !== opRef.current) return;
        host.webPushSubscribed = subscribed;
    });
}

export async function askForNotificationsImpl(host: PushPanelHost): Promise<void> {
    const next = await requestNotificationPermission();
    if (!host.isConnected) return;
    host.notificationState = next;
    host.notificationStatus = notificationResultText(next);
    host.notificationStatusError = next === 'denied';
}

export async function enableWebPushNowImpl(host: PushPanelHost, opRef: { current: number }): Promise<void> {
    const op = ++opRef.current;
    const result = await enablePushSubscription();
    if (!host.isConnected || op !== opRef.current) return;
    host.webPushSubscribed = result === 'subscribed';
    host.notificationState = readNotificationState();
    host.notificationStatus =
        result === 'subscribed'
            ? 'Push is on for this device.'
            : result === 'unavailable'
              ? 'Server push is not configured on this deployment yet.'
              : result === 'denied'
                ? 'Notifications are blocked for this site.'
                : 'This browser cannot subscribe to push on this device.';
    host.notificationStatusError = result !== 'subscribed';
}

export async function disableWebPushNowImpl(host: PushPanelHost, opRef: { current: number }): Promise<void> {
    const op = ++opRef.current;
    const off = await disablePushSubscription();
    if (!host.isConnected || op !== opRef.current) return;
    if (off) host.webPushSubscribed = false;
    host.notificationStatus = off ? 'Push is off for this device.' : 'This device is still subscribed.';
    host.notificationStatusError = !off;
}

export async function sendTestNotificationImpl(host: PushPanelHost): Promise<void> {
    if (host.webPushSubscribed) {
        const reached = await sendServerTestPush();
        if (!host.isConnected) return;
        if (reached > 0) {
            host.notificationStatus = 'Test push sent to this device.';
            host.notificationStatusError = false;
            return;
        }
        const local = await showTestNotification();
        if (!host.isConnected) return;
        host.notificationStatus = local
            ? 'Push service did not reach this device; showed a local test notification instead.'
            : 'The push service did not reach this device, and no local notification was shown.';
        host.notificationStatusError = !local;
        return;
    }
    const sent = await showTestNotification();
    if (!host.isConnected) return;
    host.notificationStatus = sent ? 'Test notification sent.' : 'The browser did not show the test notification.';
    host.notificationStatusError = !sent;
}

function notificationResultText(state: NotificationState): string {
    switch (state) {
        case 'granted':
            return 'Notifications are on.';
        case 'denied':
            return "Permission was blocked. Allow notifications in your browser's site settings.";
        case 'unsupported':
            return 'This browser does not support notifications.';
        default:
            return 'Permission was not granted. You can try again.';
    }
}

/** Run the PWA install prompt and record the outcome on the panel status. */
export async function runInstallApp(host: SettingsGeneralNotificationsHost): Promise<void> {
    try {
        const result = await promptInstall();
        host.notificationStatus =
            result === 'accepted'
                ? 'Times Up installed.'
                : result === 'dismissed'
                  ? 'Install dismissed. You can install later from your browser menu.'
                  : 'Install is unavailable in this browser.';
        host.notificationStatusError = false;
    } catch {
        host.notificationStatus = 'Install could not start.';
        host.notificationStatusError = true;
    }
}

/** Re-read the permission state after an external change (denial included). */
export function refreshNotificationStateImpl(host: PushPanelHost): void {
    host.notificationState = readNotificationState();
    host.notificationStatus =
        host.notificationState === 'denied'
            ? "Still blocked. Allow notifications in this browser's site settings."
            : '';
    host.notificationStatusError = host.notificationState === 'denied';
}

export function setQuietHoursImpl(host: SettingsGeneralNotificationsHost, next: QuietHours): void {
    host.quietHours = next;
    saveQuietHours(next);
}

export function setBriefingScheduleImpl(host: SettingsGeneralNotificationsHost, next: BriefingSchedule): void {
    host.briefingSchedule = next;
    saveBriefingSchedule(next);
}

export function setBadgeEnabledImpl(host: SettingsGeneralNotificationsHost, enabled: boolean): void {
    host.badgeEnabled = enabled;
    saveBadgeEnabled(enabled);
    refreshAppBadge();
}

export function setNotificationsEnabledImpl(host: SettingsGeneralNotificationsHost, enabled: boolean): void {
    host.notificationsEnabled = enabled;
    saveNotificationsEnabled(enabled);
}

/** Usage host surface for the opt-in toggle. */
export interface UsagePanelHost {
    usageEnabled: boolean;
}

export function setUsageEnabledImpl(host: UsagePanelHost, enabled: boolean): void {
    host.usageEnabled = enabled;
    saveUsageEnabled(enabled);
    if (enabled) void flushUsageNow();
}
