/**
 * The profile-meta half of the apps launcher: read and save the signed-in
 * user's launcher filter text and pinned apps on user-api
 * (POST /me/meta, CSRF-token pair like every other umbrella call).
 *
 * Every function resolves soft: an anonymous or offline user gets null/false
 * and the launcher still works, just without persistence.
 */
import { API_VERSION, API_VERSION_HEADER, CSRF_HEADER, fetchCsrfToken, type SessionClient } from 'user-client';

export interface AppsMeta {
    appsFilter: string;
    appsPinned: string[];
}

export const EMPTY_APPS_META: AppsMeta = { appsFilter: '', appsPinned: [] };

const APPS_FILTER_MAX = 100;
const APPS_PINNED_MAX = 32;
const APP_ID_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function textOf(record: Record<string, unknown>, key: string): string {
    const value = record[key];
    return typeof value === 'string' ? value : '';
}

/**
 * Parse a /me body (or a bare meta body) into launcher meta. Anything
 * malformed falls back to the empty default field-by-field.
 */
export function parseAppsMeta(value: unknown): AppsMeta {
    if (typeof value !== 'object' || value === null) return { ...EMPTY_APPS_META };
    const record = value as Record<string, unknown>;
    const nested = record['meta'];
    const meta = typeof nested === 'object' && nested !== null ? (nested as Record<string, unknown>) : record;
    const pinnedRaw = meta['appsPinned'];
    const appsPinned: string[] = [];
    if (Array.isArray(pinnedRaw)) {
        for (const item of pinnedRaw) {
            if (typeof item === 'string' && APP_ID_SLUG.test(item) && !appsPinned.includes(item)) {
                appsPinned.push(item);
                if (appsPinned.length >= APPS_PINNED_MAX) break;
            }
        }
    }
    return { appsFilter: textOf(meta, 'appsFilter').slice(0, APPS_FILTER_MAX), appsPinned };
}

/** GET /me and read its meta block. Null when signed out or unreachable. */
export async function fetchAppsMeta(
    identityBase: string,
    doFetch: typeof globalThis.fetch = globalThis.fetch,
): Promise<AppsMeta | null> {
    try {
        const response = await doFetch(identityBase.replace(/\/+$/, '') + '/me', {
            credentials: 'include',
            headers: { [API_VERSION_HEADER]: API_VERSION },
        });
        if (!response.ok) return null;
        return parseAppsMeta(await response.json());
    } catch {
        return null;
    }
}

/** POST /me/meta with the CSRF pair. False when the save did not land. */
export async function saveAppsMeta(
    identityBase: string,
    meta: AppsMeta,
    doFetch: typeof globalThis.fetch = globalThis.fetch,
): Promise<boolean> {
    const base = identityBase.replace(/\/+$/, '');
    const client: SessionClient = { base, fetch: doFetch };
    const token = await fetchCsrfToken(client);
    if (token === null) return false;
    try {
        const response = await doFetch(base + '/me/meta', {
            method: 'POST',
            credentials: 'include',
            headers: {
                [API_VERSION_HEADER]: API_VERSION,
                [CSRF_HEADER]: token,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ appsFilter: meta.appsFilter, appsPinned: meta.appsPinned }),
        });
        return response.ok;
    } catch {
        return false;
    }
}
