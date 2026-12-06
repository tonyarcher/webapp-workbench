import { authorizeUrl, challengeS256, endSession, parseJwtPayload, randomVerifier } from 'user-client';
import { appConfig, resolveIdentityBase } from './config';

const MS_PER_SECOND = 1000;
const PKCE_VERIFIER_BYTES = 32;

const CLIENT_ID = 'times-up';
const TOKENS_KEY = 'times-up.auth.tokens';
const LEGACY_TOKENS_KEY = 'rss.auth.tokens';
const ACCOUNTS_KEY = 'times-up.auth.accounts';
const ACTIVE_KEY = 'times-up.auth.active';
const VERIFIER_KEY = 'times-up.auth.verifier';
const STATE_KEY = 'times-up.auth.state';
const ADDING_KEY = 'times-up.auth.adding';

export interface AuthTokens {
    access: string;
    refresh: string;
    exp: number;
}

export interface SavedAccount {
    id: string;
    username: string;
    tokens: AuthTokens;
}

function identityBase(): string {
    // The asset origin must name the identity service: it runs on the gateway,
    // so `location.origin` is only correct for the same-origin deploy. The
    // config is set at boot by the entry point, which owns the DOM read.
    return resolveIdentityBase(appConfig().identityBase, location.origin);
}

function tokenEndpoint(): string {
    return `${identityBase()}/oauth/token`;
}

/** Redirect URI registered for this client in oauth_redirect_uris. */
export function redirectUri(): string {
    return new URL(import.meta.env.BASE_URL, location.origin).toString();
}

export function tokenExp(token: string): number | null {
    const exp = parseJwtPayload(token)?.['exp'];
    return typeof exp === 'number' ? exp : null;
}

export function isTokenFresh(exp: number, nowSec: number = Date.now() / MS_PER_SECOND): boolean {
    return exp - nowSec > 60;
}

function asTokens(value: unknown): AuthTokens | null {
    if (typeof value !== 'object' || value === null) return null;
    const parsed = value as Partial<AuthTokens>;
    if (typeof parsed.access !== 'string' || typeof parsed.refresh !== 'string') return null;
    if (typeof parsed.exp !== 'number') return null;
    return { access: parsed.access, refresh: parsed.refresh, exp: parsed.exp };
}

function accountId(tokens: AuthTokens): string | null {
    const payload = parseJwtPayload(tokens.access);
    const sub = payload?.['sub'];
    if (typeof sub === 'string' && sub) return sub;
    const name = payload?.['preferred_username'];
    if (typeof name === 'string' && name) return `name:${name}`;
    return 'no-sub';
}

function accountUsername(tokens: AuthTokens): string {
    const name = parseJwtPayload(tokens.access)?.['preferred_username'];
    return typeof name === 'string' && name ? name : 'Account';
}

function readAccounts(): SavedAccount[] {
    try {
        const raw = localStorage.getItem(ACCOUNTS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as unknown;
            if (!Array.isArray(parsed)) return [];
            const out: SavedAccount[] = [];
            for (const item of parsed) {
                if (typeof item !== 'object' || item === null) continue;
                const rec = item as Partial<SavedAccount>;
                const tokens = asTokens(rec.tokens);
                if (typeof rec.id !== 'string' || !rec.id || !tokens) continue;
                const username =
                    typeof rec.username === 'string' && rec.username ? rec.username : accountUsername(tokens);
                out.push({ id: rec.id, username, tokens });
            }
            return out;
        }
        const legacy = asTokens(JSON.parse(localStorage.getItem(TOKENS_KEY) ?? 'null') as unknown);
        if (!legacy) return [];
        const id = accountId(legacy);
        if (!id) return [];
        const migrated = [{ id, username: accountUsername(legacy), tokens: legacy }];
        writeAccounts(migrated);
        localStorage.setItem(ACTIVE_KEY, id);
        localStorage.removeItem(TOKENS_KEY);
        return migrated;
    } catch {
        return [];
    }
}

function writeAccounts(accounts: SavedAccount[]): void {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    localStorage.removeItem(LEGACY_TOKENS_KEY);
}

function activeAccountId(): string | null {
    const active = localStorage.getItem(ACTIVE_KEY);
    const accounts = readAccounts();
    if (active && accounts.some((account) => account.id === active)) return active;
    const first = accounts[0]?.id ?? null;
    if (first) localStorage.setItem(ACTIVE_KEY, first);
    return first;
}

function loadTokens(): AuthTokens | null {
    const id = activeAccountId();
    if (!id) return null;
    return readAccounts().find((account) => account.id === id)?.tokens ?? null;
}

function storeActiveTokens(tokens: AuthTokens): SavedAccount | null {
    const id = accountId(tokens);
    if (!id) return null;
    const account: SavedAccount = { id, username: accountUsername(tokens), tokens };
    const accounts = readAccounts().filter((item) => item.id !== id);
    accounts.unshift(account);
    writeAccounts(accounts);
    localStorage.setItem(ACTIVE_KEY, id);
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
    return account;
}

function clearAllAccounts(): void {
    localStorage.removeItem(ACCOUNTS_KEY);
    localStorage.removeItem(ACTIVE_KEY);
    localStorage.removeItem(TOKENS_KEY);
    localStorage.removeItem(LEGACY_TOKENS_KEY);
}

function clearActiveSessionOnly(): void {
    localStorage.removeItem(ACTIVE_KEY);
    localStorage.removeItem(TOKENS_KEY);
    localStorage.removeItem(LEGACY_TOKENS_KEY);
}

function toTokens(body: unknown): AuthTokens | null {
    if (typeof body !== 'object' || body === null) return null;
    const { access_token: access, refresh_token: refresh, expires_in: expiresIn } = body as Record<string, unknown>;
    if (typeof access !== 'string' || typeof refresh !== 'string') return null;
    if (typeof expiresIn !== 'number') return null;
    return { access, refresh, exp: Math.floor(Date.now() / MS_PER_SECOND) + expiresIn };
}

async function postToken(form: Record<string, string>): Promise<AuthTokens | null> {
    const res = await fetch(tokenEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form),
    });
    if (!res.ok) return null;
    return toTokens((await res.json()) as unknown);
}

export function hasSession(): boolean {
    return loadTokens() !== null;
}

export function currentUsername(): string | null {
    const tokens = loadTokens();
    if (!tokens) return null;
    const name = parseJwtPayload(tokens.access)?.['preferred_username'];
    return typeof name === 'string' ? name : null;
}

export function currentAccountId(): string | null {
    const tokens = loadTokens();
    if (!tokens) return null;
    return accountId(tokens);
}

export function listSavedAccounts(): SavedAccount[] {
    return readAccounts();
}

export async function startLogin(): Promise<void> {
    const verifier = randomVerifier();
    const state = randomVerifier(PKCE_VERIFIER_BYTES);
    sessionStorage.setItem(VERIFIER_KEY, verifier);
    sessionStorage.setItem(STATE_KEY, state);
    location.assign(
        authorizeUrl({
            authorizeEndpoint: `${identityBase()}/oauth/authorize`,
            clientId: CLIENT_ID,
            redirectUri: redirectUri(),
            challenge: await challengeS256(verifier),
            state,
        }),
    );
}

export async function addAccount(): Promise<void> {
    // End the identity-server browser session so /oauth/authorize asks for
    // credentials instead of auto-approving the current user. Saved account
    // tokens remain local and can be switched back without a password.
    await endSession({ base: identityBase() });
    sessionStorage.setItem(ADDING_KEY, '1');
    await startLogin();
}

function takeCallbackParams(): { code: string; state: string } | null {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state) return null;
    history.replaceState(null, '', redirectUri());
    return { code, state };
}

/** Exchange an OAuth callback code for tokens. True when a session starts. */
export async function finishLoginFromCallback(): Promise<boolean> {
    const params = takeCallbackParams();
    if (!params) return false;
    const expected = sessionStorage.getItem(STATE_KEY);
    const verifier = sessionStorage.getItem(VERIFIER_KEY);
    sessionStorage.removeItem(STATE_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
    sessionStorage.removeItem(ADDING_KEY);
    if (!expected || expected !== params.state || !verifier) {
        throw new Error('Sign-in reply did not match this browser session. Try signing in again.');
    }
    const tokens = await postToken({
        grant_type: 'authorization_code',
        code: params.code,
        client_id: CLIENT_ID,
        redirect_uri: redirectUri(),
        code_verifier: verifier,
    });
    if (!tokens) throw new Error('Sign-in was refused. Try signing in again.');
    storeActiveTokens(tokens);
    return true;
}

export async function refreshTokens(): Promise<AuthTokens | null> {
    if (!inflightRefresh) {
        inflightRefresh = doRefresh().finally(() => {
            inflightRefresh = null;
        });
    }
    return inflightRefresh;
}

async function doRefresh(): Promise<AuthTokens | null> {
    const current = loadTokens();
    if (!current) return null;
    const epoch = sessionEpoch;
    const next = await postToken({ grant_type: 'refresh_token', refresh_token: current.refresh });
    if (epoch !== sessionEpoch) return null;
    if (!next) {
        // Another in-flight refresh may have rotated already; only drop the
        // session when the stored token is still the one that failed.
        if (loadTokens()?.refresh === current.refresh) {
            const removed = currentAccountId();
            const nextAccount = removeSavedAccount(removed);
            if (typeof window !== 'undefined') {
                window.dispatchEvent(
                    new CustomEvent('times-up-auth-changed', { detail: { removed, next: nextAccount?.id ?? null } }),
                );
            }
        }
        return null;
    }
    storeActiveTokens(next);
    return next;
}

let inflightRefresh: Promise<AuthTokens | null> | null = null;

export async function getAccessToken(): Promise<string | null> {
    const current = loadTokens();
    if (!current) return null;
    if (isTokenFresh(current.exp)) return current.access;
    return (await refreshTokens())?.access ?? null;
}

export function switchAccount(id: string): SavedAccount | null {
    const account = readAccounts().find((item) => item.id === id);
    if (!account) return null;
    localStorage.setItem(ACTIVE_KEY, account.id);
    localStorage.setItem(TOKENS_KEY, JSON.stringify(account.tokens));
    sessionEpoch += 1;
    return account;
}

export function removeSavedAccount(id: string | null): SavedAccount | null {
    if (!id) return null;
    const accounts = readAccounts();
    const remaining = accounts.filter((item) => item.id !== id);
    writeAccounts(remaining);
    if (localStorage.getItem(ACTIVE_KEY) === id) {
        const next = remaining[0] ?? null;
        if (next) {
            localStorage.setItem(ACTIVE_KEY, next.id);
            localStorage.setItem(TOKENS_KEY, JSON.stringify(next.tokens));
        } else {
            clearActiveSessionOnly();
        }
        sessionEpoch += 1;
        return next;
    }
    if (remaining.length === 0) clearActiveSessionOnly();
    return readAccounts().find((item) => item.id === localStorage.getItem(ACTIVE_KEY)) ?? null;
}

/**
 * Drop local tokens and end the identity session.
 *
 * Both halves are needed. Clearing tokens alone leaves the wb_session cookie on
 * the server, /oauth/authorize honours it, and the next sign-in returns straight
 * to the reader without ever asking for credentials -- which reads as a sign-out
 * that did nothing. Resolves false when the server call did not complete, so the
 * caller can say the sign-out did not take rather than claim it did.
 */
export async function logout(): Promise<{ ended: boolean; next: SavedAccount | null }> {
    const current = currentAccountId();
    const next = removeSavedAccount(current);
    if (next) {
        // Keep the identity server session alive so other saved accounts remain
        // usable without a password. The active account switched locally.
        return { ended: true, next };
    }
    clearAllAccounts();
    sessionEpoch += 1;
    return { ended: await endSession({ base: identityBase() }), next: null };
}

export async function logoutAll(): Promise<boolean> {
    clearAllAccounts();
    sessionEpoch += 1;
    return endSession({ base: identityBase() });
}

/** Bumps on logout; ingest paths skip writes from a previous session. */
export function authEpoch(): number {
    return sessionEpoch;
}

let sessionEpoch = 0;
