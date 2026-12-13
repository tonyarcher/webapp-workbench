// Mastodon-API OAuth sign-in: per-instance app registration, authorize URL,
// code exchange, credential verification, and token revocation. Works
// against any server speaking the Mastodon API (Mastodon, Pleroma, Akkoma,
// GoToSocial, ...). Pure network helpers — storage and navigation belong
// to the consuming app. No password is ever sent; tokens never appear in
// error messages.
import { HTTP_OK_STATUS, MastodonApiError, mastodonGet, mastodonPostForm } from './http';
import type { FetchImpl } from './http';
import type { MastodonAppRegistration } from './types';

const HTTP_UNAUTHORIZED = 401;
const APPS_PATH = '/api/v1/apps';
const TOKEN_PATH = '/oauth/token';
const REVOKE_PATH = '/oauth/revoke';
const CREDENTIALS_PATH = '/api/v1/accounts/verify_credentials';

/** Scopes requested at registration and authorize time. `push` is included
 *  because a token minted without it can never subscribe to Web Push. */
export const MASTODON_OAUTH_SCOPES = 'read write follow push';

// 16 random bytes hex-encode to a 32-char state token; 256 is the byte range.
const OAUTH_STATE_BYTES = 16;
const BYTE_VALUES = 256;
const HEX_BYTE_LENGTH = 2;
const HEX_RADIX = 16;

export interface BeginMastodonOAuth {
    authorizeUrl: string;
    registration: MastodonAppRegistration;
    state: string;
}

/** A verified sign-in: the access token plus the account acct it belongs to. */
export interface MastodonSession {
    accessToken: string;
    username: string;
}

interface RawAppRegistration {
    client_id?: string;
    client_secret?: string;
}

interface RawTokenResponse {
    access_token?: string;
}

interface RawCredentials {
    acct?: string;
    username?: string;
}

/** Callback URL for the consuming app deployed at `appUrl` (any path inside it). */
export function oauthRedirectUri(appUrl: string): string {
    const url = new URL(appUrl);
    const directory = url.pathname.endsWith('/')
        ? url.pathname
        : url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1);
    return `${url.origin}${directory}oauth-callback.html`;
}

/** Unguessable state for one authorize round trip. */
export function newOAuthState(): string {
    const bytes = new Uint8Array(OAUTH_STATE_BYTES);
    const cryptoApi = globalThis.crypto;
    if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
    else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * BYTE_VALUES);
    const encoded = Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(HEX_BYTE_LENGTH, '0')).join('');
    return encoded;
}

function assertRegistration(data: unknown, instance: string): RawAppRegistration {
    const registration = data as RawAppRegistration | null;
    if (!registration?.client_id || !registration?.client_secret) {
        throw new MastodonApiError(`Unexpected response from ${instance} for ${APPS_PATH}`, HTTP_OK_STATUS);
    }
    return registration;
}

/** Registers an app on the instance (once; callers cache the registration). */
export async function registerMastodonApp(
    instance: string,
    redirectUri: string,
    appName: string,
    website: string,
    fetchImpl: FetchImpl = fetch,
): Promise<MastodonAppRegistration> {
    const data = await mastodonPostForm(
        instance,
        APPS_PATH,
        {
            client_name: appName,
            redirect_uris: redirectUri,
            scopes: MASTODON_OAUTH_SCOPES,
            website,
        },
        fetchImpl,
    );
    const raw = assertRegistration(data, instance);
    const registration: MastodonAppRegistration = {
        instance,
        clientId: raw.client_id ?? '',
        clientSecret: raw.client_secret ?? '',
        redirectUri,
        registeredAt: Date.now(),
    };
    return registration;
}

export function buildAuthorizeUrl(registration: MastodonAppRegistration, state: string): string {
    const params = new URLSearchParams({
        client_id: registration.clientId,
        redirect_uri: registration.redirectUri,
        response_type: 'code',
        scope: MASTODON_OAUTH_SCOPES,
        state,
    });
    const authorizeUrl = `https://${registration.instance}/oauth/authorize?${params.toString()}`;
    return authorizeUrl;
}

/**
 * Starts a sign-in: reuses the cached registration when one is passed,
 * otherwise registers a new app. Returns the authorize URL to open.
 */
export async function beginMastodonOAuth(
    instance: string,
    redirectUri: string,
    appName: string,
    website: string,
    cached: MastodonAppRegistration | null,
    fetchImpl: FetchImpl = fetch,
): Promise<BeginMastodonOAuth> {
    const registration = cached ?? (await registerMastodonApp(instance, redirectUri, appName, website, fetchImpl));
    const state = newOAuthState();
    const begun: BeginMastodonOAuth = { authorizeUrl: buildAuthorizeUrl(registration, state), registration, state };
    return begun;
}

/** Exchanges an authorization code for an access token (never logged). */
export async function exchangeMastodonCode(
    registration: MastodonAppRegistration,
    code: string,
    fetchImpl: FetchImpl = fetch,
): Promise<string> {
    const data = await mastodonPostForm(
        registration.instance,
        TOKEN_PATH,
        {
            grant_type: 'authorization_code',
            client_id: registration.clientId,
            client_secret: registration.clientSecret,
            redirect_uri: registration.redirectUri,
            code,
        },
        fetchImpl,
    );
    const token = (data as RawTokenResponse | null)?.access_token;
    if (!token) {
        throw new MastodonApiError(
            `Instance ${registration.instance} did not return an access token for ${TOKEN_PATH}`,
            HTTP_OK_STATUS,
        );
    }
    return token;
}

/** Verifies a token and returns the account acct it belongs to. */
export async function verifyMastodonCredentials(
    instance: string,
    accessToken: string,
    fetchImpl: FetchImpl = fetch,
): Promise<string> {
    let data: unknown;
    try {
        data = await mastodonGet(instance, CREDENTIALS_PATH, {}, fetchImpl, accessToken);
    } catch (error) {
        if (error instanceof MastodonApiError && error.status === HTTP_UNAUTHORIZED) {
            throw new MastodonApiError(
                `Your session on ${instance} has expired or was revoked. Sign in again to reconnect this account.`,
                HTTP_UNAUTHORIZED,
            );
        }
        throw error;
    }
    const credentials = data as RawCredentials | null;
    const acct = credentials?.acct ?? credentials?.username;
    if (!acct) {
        throw new MastodonApiError(`Unexpected response from ${instance} for ${CREDENTIALS_PATH}`, HTTP_OK_STATUS);
    }
    return acct;
}

/** Full callback completion: code -> token -> verified acct session. */
export async function completeMastodonOAuth(
    registration: MastodonAppRegistration,
    code: string,
    fetchImpl: FetchImpl = fetch,
): Promise<MastodonSession> {
    const accessToken = await exchangeMastodonCode(registration, code, fetchImpl);
    const username = await verifyMastodonCredentials(registration.instance, accessToken, fetchImpl);
    const session: MastodonSession = { accessToken, username };
    return session;
}

/** Best-effort server-side revocation on logout; callers always delete locally. */
export async function revokeMastodonToken(
    registration: MastodonAppRegistration,
    accessToken: string,
    fetchImpl: FetchImpl = fetch,
): Promise<void> {
    await mastodonPostForm(
        registration.instance,
        REVOKE_PATH,
        {
            client_id: registration.clientId,
            client_secret: registration.clientSecret,
            token: accessToken,
        },
        fetchImpl,
    );
}

/** Distinct copy for a denied or failed authorize round trip. */
export function oauthDenialMessage(instance: string, errorParam: string): string {
    const message = `Sign-in on ${instance} was cancelled or denied (${errorParam}). No session was saved — try again when ready.`;
    return message;
}
