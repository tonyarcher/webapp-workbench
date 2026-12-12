// Per-instance Mastodon OAuth app registrations (B3) plus the transient
// sign-in pending state. Registrations live in IndexedDB beside the auth
// sessions; the pending state lives in sessionStorage because it must
// survive the round trip to the instance authorize page in the same tab
// and must not outlive it.
import type { MastodonAppRegistration } from '../types';
import { getDB } from './schema';

const PENDING_KEY = 'eightball-oauth-pending';
const CALLBACK_KEY = 'eightball-oauth-callback';
const ERROR_KEY = 'eightball-oauth-error';

export interface PendingOAuthLogin {
    instance: string;
    state: string;
    redirectUri: string;
}

export interface OAuthCallback {
    code: string | null;
    state: string | null;
    error: string | null;
}

export async function getOAuthApp(instance: string): Promise<MastodonAppRegistration | null> {
    const db = await getDB();
    const record = await db.get('oauthApps', instance);
    if (!record) return null;
    const { key: _key, ...registration } = record;
    return registration;
}

export async function putOAuthApp(registration: MastodonAppRegistration): Promise<void> {
    const db = await getDB();
    await db.put('oauthApps', { key: registration.instance, ...registration });
}

export async function deleteOAuthApp(instance: string): Promise<void> {
    const db = await getDB();
    await db.delete('oauthApps', instance);
}

function storage(): Storage | null {
    try {
        return typeof sessionStorage === 'undefined' ? null : sessionStorage;
    } catch {
        return null;
    }
}

function readJson<T>(key: string): T | null {
    const store = storage();
    if (!store) return null;
    try {
        const raw = store.getItem(key);
        return raw ? (JSON.parse(raw) as T) : null;
    } catch {
        return null;
    }
}

function writeJson(key: string, value: unknown): void {
    const store = storage();
    if (!store) return;
    try {
        store.setItem(key, JSON.stringify(value));
    } catch {
        // Tab-scoped storage is best-effort; a failed write surfaces as a
        // missing pending login at callback time, never a stored credential.
    }
}

function clearKey(key: string): void {
    const store = storage();
    if (!store) return;
    try {
        store.removeItem(key);
    } catch {
        // ignore
    }
}

export function savePendingOAuthLogin(pending: PendingOAuthLogin): void {
    writeJson(PENDING_KEY, pending);
}

export function loadPendingOAuthLogin(): PendingOAuthLogin | null {
    return readJson<PendingOAuthLogin>(PENDING_KEY);
}

export function clearPendingOAuthLogin(): void {
    clearKey(PENDING_KEY);
}

export function saveOAuthCallback(callback: OAuthCallback): void {
    writeJson(CALLBACK_KEY, callback);
}

export function loadOAuthCallback(): OAuthCallback | null {
    return readJson<OAuthCallback>(CALLBACK_KEY);
}

export function clearOAuthCallback(): void {
    clearKey(CALLBACK_KEY);
}

export function saveOAuthError(message: string): void {
    writeJson(ERROR_KEY, message);
}

export function loadOAuthError(): string | null {
    return readJson<string>(ERROR_KEY);
}

export function clearOAuthError(): void {
    clearKey(ERROR_KEY);
}
