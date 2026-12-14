/**
 * The profile-meta half of the apps launcher: read and save the signed-in
 * user's launcher filter text and pinned apps on user-api (POST /me/meta).
 *
 * Two auth shapes, chosen per call:
 * - OAuth bearer: when the host provides an access token (asset-origin apps
 *   hold OAuth tokens; the session cookie is SameSite=Lax and never rides
 *   cross-site), send it as Authorization and skip the CSRF pair.
 * - Session cookie: same-origin callers send credentials and the
 *   CSRF-token pair, like every other umbrella call.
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

/** Supplies an OAuth access token, or null when signed out. Host-owned. */
export type AccessTokenProvider = () => Promise<string | null>;

export interface MetaClientOptions {
    accessToken?: AccessTokenProvider;
    fetch?: typeof globalThis.fetch;
}

async function resolveBearer(options?: MetaClientOptions): Promise<string | null> {
    try {
        const token = await options?.accessToken?.();
        return typeof token === 'string' && token.length > 0 ? token : null;
    } catch {
        return null;
    }
}

function metaFetch(options?: MetaClientOptions): typeof globalThis.fetch {
    return options?.fetch ?? globalThis.fetch;
}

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

/** Base URL with trailing slashes removed (loop, not a regex: linear on any input). */
function trimTrailingSlashes(value: string): string {
    let end = value.length;
    while (end > 0 && value[end - 1] === '/') end--;
    return value.slice(0, end);
}

/** GET /me and read its meta block. Null when signed out or unreachable. */
export async function fetchAppsMeta(identityBase: string, options?: MetaClientOptions): Promise<AppsMeta | null> {
    const bearer = await resolveBearer(options);
    try {
        const response = await metaFetch(options)(trimTrailingSlashes(identityBase) + '/me', {
            credentials: bearer !== null ? 'omit' : 'include',
            headers: {
                [API_VERSION_HEADER]: API_VERSION,
                ...(bearer !== null ? { Authorization: 'Bearer ' + bearer } : {}),
            },
        });
        if (!response.ok) return null;
        return parseAppsMeta(await response.json());
    } catch {
        return null;
    }
}

/** POST /me/meta. False when the save did not land. */
export async function saveAppsMeta(
    identityBase: string,
    meta: AppsMeta,
    options?: MetaClientOptions,
): Promise<boolean> {
    const base = trimTrailingSlashes(identityBase);
    const doFetch = metaFetch(options);
    const bearer = await resolveBearer(options);
    const csrf = bearer !== null ? null : await fetchCsrfToken({ base, fetch: doFetch } satisfies SessionClient);
    if (bearer === null && csrf === null) return false;
    try {
        const response = await doFetch(base + '/me/meta', {
            method: 'POST',
            credentials: bearer !== null ? 'omit' : 'include',
            headers: {
                [API_VERSION_HEADER]: API_VERSION,
                ...(bearer !== null ? { Authorization: 'Bearer ' + bearer } : { [CSRF_HEADER]: csrf ?? '' }),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ appsFilter: meta.appsFilter, appsPinned: meta.appsPinned }),
        });
        return response.ok;
    } catch {
        return false;
    }
}
