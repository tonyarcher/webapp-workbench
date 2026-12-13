// Workbench identity sign-in (S8): OAuth2 authorization code + PKCE against
// user-api via the shared user-client package, following the Times Up
// pattern at single-account scale. This proves workbench identity only —
// per-instance sessions (Lemmy JWTs, Mastodon OAuth tokens) are untouched
// and no fediverse credential ever flows through user-api.
//
// Storage and fetch are injected (defaults read the browser globals) so the
// whole sequence is smoke-testable with fakes in Node.
import { authorizeUrl, challengeS256, endSession, parseJwtPayload, randomVerifier } from 'user-client';
import type { SessionClient } from 'user-client';
import { appConfig, resolveIdentityBase } from './config';

const MS_PER_SECOND = 1000;
const FRESHNESS_SKEW_SEC = 60;
const PKCE_VERIFIER_BYTES = 32;

export const WORKBENCH_CLIENT_ID = 'eightball';
const TOKENS_KEY = 'eightball.auth.tokens';
const VERIFIER_KEY = 'eightball.auth.verifier';
const STATE_KEY = 'eightball.auth.state';
const ERROR_KEY = 'eightball.auth.error';

/** Minimal storage surface used here (localStorage / sessionStorage shape). */
export interface KeyValueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

export interface WorkbenchTokens {
    access: string;
    refresh: string;
    exp: number;
}

export interface WorkbenchAuthDeps {
    identityBase: string;
    redirectUri: string;
    fetchImpl?: typeof fetch;
    local?: KeyValueStorage;
    session?: KeyValueStorage;
    nowMs?: () => number;
}

function globalStorage(kind: 'local' | 'session'): KeyValueStorage | undefined {
    try {
        const store = kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage;
        return store ?? undefined;
    } catch {
        return undefined;
    }
}

/** Browser defaults: identity base from the runtime config, redirect to this page. */
export function browserWorkbenchDeps(): WorkbenchAuthDeps {
    const origin = typeof location === 'undefined' ? '' : location.origin;
    const base = resolveIdentityBase(appConfig().identityBase, origin);
    const redirectUri = typeof location === 'undefined' ? `${base}/` : new URL('./', location.href).toString();
    const deps: WorkbenchAuthDeps = { identityBase: base, redirectUri };
    return deps;
}

function nowSec(deps: WorkbenchAuthDeps): number {
    const nowMs = deps.nowMs ?? Date.now;
    return Math.floor(nowMs() / MS_PER_SECOND);
}

function tokenEndpoint(deps: WorkbenchAuthDeps): string {
    return `${deps.identityBase}/oauth/token`;
}

function asTokens(value: unknown): WorkbenchTokens | null {
    if (typeof value !== 'object' || value === null) return null;
    const parsed = value as Partial<WorkbenchTokens>;
    if (typeof parsed.access !== 'string' || typeof parsed.refresh !== 'string') return null;
    if (typeof parsed.exp !== 'number') return null;
    const tokens: WorkbenchTokens = { access: parsed.access, refresh: parsed.refresh, exp: parsed.exp };
    return tokens;
}

function toTokens(body: unknown, deps: WorkbenchAuthDeps): WorkbenchTokens | null {
    if (typeof body !== 'object' || body === null) return null;
    const record = body as Record<string, unknown>;
    const access = record['access_token'];
    const refresh = record['refresh_token'];
    const expiresIn = record['expires_in'];
    if (typeof access !== 'string' || typeof refresh !== 'string') return null;
    if (typeof expiresIn !== 'number') return null;
    const tokens: WorkbenchTokens = { access, refresh, exp: nowSec(deps) + expiresIn };
    return tokens;
}

async function postToken(deps: WorkbenchAuthDeps, form: Record<string, string>): Promise<WorkbenchTokens | null> {
    const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
    let response: Response;
    try {
        response = await fetchImpl(tokenEndpoint(deps), {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(form),
        });
    } catch {
        return null;
    }
    if (!response.ok) return null;
    const tokens = toTokens((await response.json()) as unknown, deps);
    return tokens;
}

/** Stored workbench tokens, or null when signed out / storage unavailable. */
export function loadWorkbenchTokens(deps: WorkbenchAuthDeps): WorkbenchTokens | null {
    const store = deps.local ?? globalStorage('local');
    if (!store) return null;
    try {
        return asTokens(JSON.parse(store.getItem(TOKENS_KEY) ?? 'null') as unknown);
    } catch {
        return null;
    }
}

function saveWorkbenchTokens(deps: WorkbenchAuthDeps, tokens: WorkbenchTokens): void {
    const store = deps.local ?? globalStorage('local');
    if (!store) return;
    try {
        store.setItem(TOKENS_KEY, JSON.stringify(tokens));
    } catch {
        // Storage full/blocked: the session simply does not persist.
    }
}

function clearWorkbenchTokens(deps: WorkbenchAuthDeps): void {
    const store = deps.local ?? globalStorage('local');
    if (!store) return;
    try {
        store.removeItem(TOKENS_KEY);
    } catch {
        // ignore
    }
}

/** Display name from the access token claims, or null when signed out. */
export function workbenchUsername(deps: WorkbenchAuthDeps): string | null {
    const tokens = loadWorkbenchTokens(deps);
    if (!tokens) return null;
    const name = parseJwtPayload(tokens.access)?.['preferred_username'];
    return typeof name === 'string' && name ? name : null;
}

export function hasWorkbenchSession(deps: WorkbenchAuthDeps): boolean {
    return loadWorkbenchTokens(deps) !== null;
}

/**
 * Begins sign-in: stores a fresh PKCE verifier + state in tab storage and
 * returns the user-api authorize URL for the caller to navigate to.
 */
export async function startWorkbenchLogin(deps: WorkbenchAuthDeps): Promise<string> {
    const session = deps.session ?? globalStorage('session');
    const verifier = randomVerifier();
    const state = randomVerifier(PKCE_VERIFIER_BYTES);
    if (session) {
        try {
            session.setItem(VERIFIER_KEY, verifier);
            session.setItem(STATE_KEY, state);
            session.removeItem(ERROR_KEY);
        } catch {
            // Tab storage unavailable: the callback will report the mismatch.
        }
    }
    const url = authorizeUrl({
        authorizeEndpoint: `${deps.identityBase}/oauth/authorize`,
        clientId: WORKBENCH_CLIENT_ID,
        redirectUri: deps.redirectUri,
        challenge: await challengeS256(verifier),
        state,
    });
    return url;
}

/**
 * Completes a sign-in callback (`?code=&state=` on this page). Returns true
 * when a session was stored, false when no callback was present. Throws with
 * user-facing copy on state mismatch or a refused exchange; the caller
 * records that message for display and never leaves a half-session behind.
 */
export async function finishWorkbenchLoginFromCallback(deps: WorkbenchAuthDeps, search: string): Promise<boolean> {
    const params = new URLSearchParams(search);
    const code = params.get('code');
    const state = params.get('state');
    const errorParam = params.get('error');
    if (!code && errorParam) {
        // IdP denial/error redirect (no code): clear the pending PKCE state
        // and surface the denial instead of treating it as "no callback".
        const session = deps.session ?? globalStorage('session');
        session?.removeItem(STATE_KEY);
        session?.removeItem(VERIFIER_KEY);
        throw new Error('Sign-in was cancelled or denied (' + errorParam + '). Try signing in again.');
    }
    if (!code || !state) {
        if (code || state) {
            // Partial callback (one of code/state): a malformed reply, never
            // a silent no-op — clear pending state and say so.
            const session = deps.session ?? globalStorage('session');
            session?.removeItem(STATE_KEY);
            session?.removeItem(VERIFIER_KEY);
            throw new Error('Sign-in reply was incomplete. Try signing in again.');
        }
        return false;
    }
    const session = deps.session ?? globalStorage('session');
    const expected = session?.getItem(STATE_KEY) ?? null;
    const verifier = session?.getItem(VERIFIER_KEY) ?? null;
    session?.removeItem(STATE_KEY);
    session?.removeItem(VERIFIER_KEY);
    if (!expected || expected !== state || !verifier) {
        throw new Error('Sign-in reply did not match this browser session. Try signing in again.');
    }
    const tokens = await postToken(deps, {
        grant_type: 'authorization_code',
        code,
        client_id: WORKBENCH_CLIENT_ID,
        redirect_uri: deps.redirectUri,
        code_verifier: verifier,
    });
    if (!tokens) throw new Error('Sign-in was refused. Try signing in again.');
    saveWorkbenchTokens(deps, tokens);
    return true;
}

/** A fresh access token, refreshing first when the stored one is near expiry. */
export async function getWorkbenchAccessToken(deps: WorkbenchAuthDeps): Promise<string | null> {
    const current = loadWorkbenchTokens(deps);
    if (!current) return null;
    if (current.exp - nowSec(deps) > FRESHNESS_SKEW_SEC) return current.access;
    const refreshed = await postToken(deps, {
        grant_type: 'refresh_token',
        client_id: WORKBENCH_CLIENT_ID,
        refresh_token: current.refresh,
    });
    if (!refreshed) {
        if (loadWorkbenchTokens(deps)?.refresh === current.refresh) clearWorkbenchTokens(deps);
        return null;
    }
    saveWorkbenchTokens(deps, refreshed);
    return refreshed.access;
}

/**
 * Signs out of the workbench identity only: the server session is ended
 * via user-client first, and local tokens are cleared only once that is
 * confirmed, so a failed call leaves a retryable signed-in state.
 * Per-instance sessions are never touched. Resolves false when the server
 * call did not complete.
 */
export async function logoutWorkbench(deps: WorkbenchAuthDeps): Promise<boolean> {
    const client: SessionClient =
        deps.fetchImpl !== undefined ? { base: deps.identityBase, fetch: deps.fetchImpl } : { base: deps.identityBase };
    const ended = await endSession(client);
    if (ended) clearWorkbenchTokens(deps);
    return ended;
}

/** Records a sign-in failure message for the account button to surface once. */
export function saveWorkbenchError(deps: WorkbenchAuthDeps, message: string): void {
    const session = deps.session ?? globalStorage('session');
    if (!session) return;
    try {
        session.setItem(ERROR_KEY, JSON.stringify(message));
    } catch {
        // ignore
    }
}

/** Reads and clears a recorded sign-in failure message. */
export function takeWorkbenchError(deps: WorkbenchAuthDeps): string | null {
    const session = deps.session ?? globalStorage('session');
    if (!session) return null;
    try {
        const raw = session.getItem(ERROR_KEY);
        session.removeItem(ERROR_KEY);
        const parsed = raw ? (JSON.parse(raw) as unknown) : null;
        return typeof parsed === 'string' ? parsed : null;
    } catch {
        return null;
    }
}
