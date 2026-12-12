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
import { button, checkboxField, el, hint, setFocusKey, timeField } from './dom';
import { PanelBase } from './base';

/** What the notifications section needs from the panel element. */
export interface NotificationsHost {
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
export const STATE_HINT: Record<NotificationState, string> = {
    unsupported: 'This browser does not support notifications. Alerts stay in the app.',
    default:
        'Times Up can notify you about alerts and briefings. The browser asks only when you press Enable, never on its own.',
    granted:
        'Alerts and briefings can reach you away from this tab. Turn Notifications off above to silence them on every device.',
    denied: "Notifications are blocked for this site. Allow them in your browser's site settings, then press Recheck.",
};

export function actionFor(host: NotificationsHost): HTMLButtonElement | null {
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
export function buildQuietHours(host: NotificationsHost): HTMLElement {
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
export function buildBriefingSchedule(host: NotificationsHost): HTMLElement {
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
export function buildWebPush(host: NotificationsHost): HTMLElement {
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

/** Manual install instructions for browsers without a native prompt (iOS Safari, Firefox). */
export function installHintText(): string {
    const agent = navigator.userAgent;
    // iPadOS reports a Macintosh desktop UA; touch points disambiguate it.
    const iosLike = /iphone|ipad|ipod/i.test(agent) || (/macintosh/i.test(agent) && navigator.maxTouchPoints > 1);
    if (iosLike) {
        return 'Install from your browser menu when available: on iPhone and iPad, tap Share, then Add to Home Screen.';
    }
    return 'Install from your browser menu when available: use the install icon in the address bar or the Install app menu entry. Installed apps launch offline.';
}

/** Install state and the count-only app-icon badge. */
export function buildBrowserSurfaces(host: NotificationsHost): HTMLElement {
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
        root.append(hint(installHintText()));
    }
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
export async function runInstallApp(host: NotificationsHost): Promise<void> {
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

export function setQuietHoursImpl(host: NotificationsHost, next: QuietHours): void {
    host.quietHours = next;
    saveQuietHours(next);
}

export function setBriefingScheduleImpl(host: NotificationsHost, next: BriefingSchedule): void {
    host.briefingSchedule = next;
    saveBriefingSchedule(next);
}

export function setBadgeEnabledImpl(host: NotificationsHost, enabled: boolean): void {
    host.badgeEnabled = enabled;
    saveBadgeEnabled(enabled);
    refreshAppBadge();
}

export function setNotificationsEnabledImpl(host: NotificationsHost, enabled: boolean): void {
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

/** Notification/push delegates, layered on the settings base. */
export abstract class NotificationsPanel extends PanelBase {
    protected webPushOpRef = { current: 0 };

    protected override onConnected(): void {
        // The reader may have changed the site permission in browser settings
        // while another panel was open, so read it again on every mount.
        this.notificationState = readNotificationState();
        this.refreshWebPushState();
    }

    private refreshWebPushState(): void {
        refreshWebPushStateImpl(this, this.webPushOpRef);
    }

    requestNotifications = (): void => void this.askForNotifications();

    /**
     * The permission prompt needs the click that led here; this only runs from
     * the panel's button. State is re-read after the await, and the element may
     * have left the page while the browser prompt was open.
     */
    private async askForNotifications(): Promise<void> {
        await askForNotificationsImpl(this);
    }

    sendTest = (): void => void this.sendTestNotification();

    enableWebPush = (): void => void this.enableWebPushNow();

    private async enableWebPushNow(): Promise<void> {
        await enableWebPushNowImpl(this, this.webPushOpRef);
    }

    disableWebPush = (): void => void this.disableWebPushNow();

    private async disableWebPushNow(): Promise<void> {
        await disableWebPushNowImpl(this, this.webPushOpRef);
    }

    private async sendTestNotification(): Promise<void> {
        await sendTestNotificationImpl(this);
    }

    /** Browsers cannot re-prompt after a denial; re-read the state instead. */
    refreshNotificationState = (): void => refreshNotificationStateImpl(this);

    /** The shared preference F1 alerts and K4 briefings read before notifying. */
    setQuietHours = (next: QuietHours): void => setQuietHoursImpl(this, next);

    /** K4 scheduled briefings: opt-in morning/evening slots in the reader's zone. */
    setBriefingSchedule = (next: BriefingSchedule): void => setBriefingScheduleImpl(this, next);

    setBadgeEnabled = (enabled: boolean): void => setBadgeEnabledImpl(this, enabled);

    setNotificationsEnabled = (enabled: boolean): void => setNotificationsEnabledImpl(this, enabled);

    installApp = (): void => void runInstallApp(this);
}
