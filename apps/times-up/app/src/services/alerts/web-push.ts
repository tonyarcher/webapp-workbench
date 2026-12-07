// Web Push subscription lifecycle (F3). The browser PushManager owns the
// subscription; the server stores endpoint + keys per reader and sends
// collapsed alert/cluster notifications when no tab is open. Permission is
// only ever requested from a click (see notifications.ts).

import { apiFetch } from '../api/api-client';
import { requestNotificationPermission } from './notifications';

const BASE64_GROUP_LENGTH = 4;

export type WebPushEnableResult = 'subscribed' | 'unsupported' | 'unavailable' | 'denied' | 'failed';

interface PushKeysJson {
    p256dh?: string;
    auth?: string;
}

function pushSupported(): boolean {
    return (
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        typeof window !== 'undefined' &&
        'PushManager' in window
    );
}

/** Base64url VAPID public key to the byte form PushManager expects. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((BASE64_GROUP_LENGTH - (base64.length % BASE64_GROUP_LENGTH)) % BASE64_GROUP_LENGTH);
    const normalized = (base64 + padding).replaceAll('-', '+').replaceAll('_', '/');
    const raw = atob(normalized);
    return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

async function pushRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (!pushSupported()) return null;
    try {
        return await navigator.serviceWorker.ready;
    } catch {
        return null;
    }
}

/** The server's VAPID public key, or null when push is not configured. */
export async function fetchVapidPublicKey(): Promise<string | null> {
    try {
        const body = (await apiFetch('/push/vapid-public-key')) as { publicKey?: unknown };
        return typeof body.publicKey === 'string' && body.publicKey ? body.publicKey : null;
    } catch {
        return null;
    }
}

export async function hasWebPushSubscription(): Promise<boolean> {
    const registration = await pushRegistration();
    if (!registration) return false;
    try {
        return (await registration.pushManager.getSubscription()) !== null;
    } catch {
        return false;
    }
}

async function postSubscription(subscription: PushSubscription): Promise<void> {
    const json = subscription.toJSON();
    const keys = (json.keys ?? {}) as PushKeysJson;
    await apiFetch('/push/subscriptions', {
        method: 'POST',
        body: JSON.stringify({
            endpoint: subscription.endpoint,
            p256dh: keys.p256dh ?? '',
            auth: keys.auth ?? '',
        }),
    });
}

/**
 * Ask for permission (click-only) and subscribe this device. An existing
 * subscription is re-posted so rotated keys replace the stored ones.
 */
export async function enableWebPush(): Promise<WebPushEnableResult> {
    if (!pushSupported()) return 'unsupported';
    const permission = await requestNotificationPermission();
    if (permission === 'unsupported') return 'unsupported';
    if (permission !== 'granted') return 'denied';
    const registration = await pushRegistration();
    if (!registration) return 'unsupported';
    const publicKey = await fetchVapidPublicKey();
    if (!publicKey) return 'unavailable';
    try {
        const existing = await registration.pushManager.getSubscription();
        const subscription =
            existing ??
            (await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(publicKey),
            }));
        await postSubscription(subscription);
        return 'subscribed';
    } catch {
        return 'failed';
    }
}

/** Unsubscribe this device locally and on the server. */
export async function disableWebPush(): Promise<boolean> {
    const registration = await pushRegistration();
    if (!registration) return false;
    try {
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) return true;
        const endpoint = subscription.endpoint;
        const local = await subscription.unsubscribe();
        try {
            await apiFetch('/push/subscriptions', {
                method: 'DELETE',
                body: JSON.stringify({ endpoint }),
            });
        } catch {
            // Local unsubscribe already stopped delivery here; the server
            // row goes stale and a 410 from the push service deletes it.
        }
        return local;
    } catch {
        return false;
    }
}

/** Server test push to this reader's subscriptions. Returns devices reached. */
export async function sendServerTestPush(): Promise<number> {
    try {
        const body = (await apiFetch('/push/test', { method: 'POST' })) as { sent?: unknown };
        return typeof body.sent === 'number' ? body.sent : 0;
    } catch {
        return 0;
    }
}
