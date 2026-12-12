// Workbench identity smoke (S8): PKCE authorize URL shape, callback code
// exchange, session restore/refresh/expiry, sign-out — all against fake
// storage and a routed mock fetch. Run via `tsx scripts/smoke.ts`.
import { parseAppConfig, resolveIdentityBase } from '../../src/services/workbench/config';
import {
    finishWorkbenchLoginFromCallback,
    getWorkbenchAccessToken,
    hasWorkbenchSession,
    loadWorkbenchTokens,
    logoutWorkbench,
    startWorkbenchLogin,
    workbenchUsername,
} from '../../src/services/workbench/workbench-auth';
import type { KeyValueStorage, WorkbenchAuthDeps } from '../../src/services/workbench/workbench-auth';
import { assert, assertRejects } from '../smoke-helpers';

const IDENTITY_BASE = 'https://thinkpad.lan/user-api';
const REDIRECT_URI = 'https://thinkpad.lan/eightball/';
const NOW_MS = 1_800_000_000_000;
const MS_PER_SECOND = 1000;
const NOW_SEC = Math.floor(NOW_MS / MS_PER_SECOND);
const HTTP_OK_STATUS = 200;
const TOKEN_LIFETIME_SEC = 3600;
const MIN_CHALLENGE_LENGTH = 40;
const MIN_STATE_LENGTH = 16;
const TWO_HOURS_MS = 7200_000;

class FakeStorage implements KeyValueStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string): string | null {
        return this.values.get(key) ?? null;
    }
    setItem(key: string, value: string): void {
        this.values.set(key, value);
    }
    removeItem(key: string): void {
        this.values.delete(key);
    }
}

function fakeJwt(username: string): string {
    const payload = Buffer.from(JSON.stringify({ sub: 'u-1', preferred_username: username })).toString('base64url');
    return `header.${payload}.signature`;
}

interface Seen {
    path: string;
    method: string;
    form: URLSearchParams;
}

function routedFetch(seen: Seen[], options: { tokenStatus?: number; logoutStatus?: number } = {}): typeof fetch {
    const impl = async (input: unknown, init?: RequestInit): Promise<Response> => {
        const url = new URL(String(input));
        const method = init?.method ?? 'GET';
        const rawBody = init?.body;
        const form =
            rawBody instanceof URLSearchParams
                ? rawBody
                : typeof rawBody === 'string'
                  ? new URLSearchParams(rawBody)
                  : new URLSearchParams();
        seen.push({ path: url.pathname, method, form });
        let payload: Record<string, unknown> = {};
        let status = HTTP_OK_STATUS;
        if (url.pathname === '/user-api/oauth/token') {
            status = options.tokenStatus ?? HTTP_OK_STATUS;
            const grant = form.get('grant_type');
            payload =
                status === HTTP_OK_STATUS
                    ? {
                          access_token: fakeJwt(grant === 'refresh_token' ? 'tony2' : 'tony'),
                          refresh_token: grant === 'refresh_token' ? 'rt-2' : 'rt-1',
                          expires_in: TOKEN_LIFETIME_SEC,
                      }
                    : { error: 'invalid_grant' };
        } else if (url.pathname === '/user-api/csrf') {
            payload = { csrf: 'csrf-tok' };
        } else if (url.pathname === '/user-api/logout') {
            status = options.logoutStatus ?? HTTP_OK_STATUS;
        }
        return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
    };
    return impl as unknown as typeof fetch;
}

function makeDeps(
    seen: Seen[],
    options: { tokenStatus?: number; logoutStatus?: number } = {},
): { deps: WorkbenchAuthDeps } {
    const deps: WorkbenchAuthDeps = {
        identityBase: IDENTITY_BASE,
        redirectUri: REDIRECT_URI,
        fetchImpl: routedFetch(seen, options),
        local: new FakeStorage(),
        session: new FakeStorage(),
        nowMs: () => NOW_MS,
    };
    return { deps };
}

export async function runWorkbenchAuthTests(): Promise<void> {
    // config resolution (Times Up shape)
    assert(parseAppConfig(null).identityBase === '', 'missing app-config yields empty identity base');
    assert(
        parseAppConfig('{"identityBase":"https://id.example/user-api"}').identityBase === 'https://id.example/user-api',
        'app-config identity base parses',
    );
    assert(
        resolveIdentityBase('', 'https://thinkpad.lan') === 'https://thinkpad.lan/user-api',
        'same-origin identity default',
    );
    assert(
        resolveIdentityBase('https://assets.example/user-api', 'https://assets.example') ===
            'https://assets.example/user-api',
        'configured identity base wins',
    );

    // authorize URL shape: PKCE S256, state, client, redirect
    const { deps } = makeDeps([]);
    assert(!hasWorkbenchSession(deps), 'signed out before login');
    const authorize = new URL(await startWorkbenchLogin(deps));
    assert(authorize.origin + authorize.pathname === `${IDENTITY_BASE}/oauth/authorize`, 'authorize hits user-api');
    assert(authorize.searchParams.get('client_id') === 'eightball', 'authorize names the eightball client');
    assert(authorize.searchParams.get('redirect_uri') === REDIRECT_URI, 'authorize carries the app redirect');
    assert(authorize.searchParams.get('response_type') === 'code', 'authorize asks for a code');
    const challenge = authorize.searchParams.get('code_challenge') ?? '';
    assert(challenge.length >= MIN_CHALLENGE_LENGTH, 'authorize carries a PKCE S256 challenge');
    assert(authorize.searchParams.get('code_challenge_method') === 'S256', 'challenge method is S256');
    const state = authorize.searchParams.get('state') ?? '';
    assert(state.length >= MIN_STATE_LENGTH, 'authorize carries an unguessable state');

    // callback exchange stores the session
    const seenExchange: Seen[] = [];
    const exchangeDeps = makeDeps(seenExchange).deps;
    const exchangeAuthorize = new URL(await startWorkbenchLogin(exchangeDeps));
    const exchangeState = exchangeAuthorize.searchParams.get('state') ?? '';
    const finished = await finishWorkbenchLoginFromCallback(exchangeDeps, `?code=code-1&state=${exchangeState}`);
    assert(finished === true, 'callback finishes a matching sign-in');
    assert(hasWorkbenchSession(exchangeDeps), 'session stored after callback');
    assert(workbenchUsername(exchangeDeps) === 'tony', 'username read from access token claims');
    const tokenCall = seenExchange.find((entry) => entry.path === '/user-api/oauth/token');
    assert(tokenCall?.form.get('grant_type') === 'authorization_code', 'exchange is an authorization_code grant');
    assert(tokenCall?.form.get('code') === 'code-1', 'exchange carries the code');
    assert(Boolean(tokenCall?.form.get('code_verifier')), 'exchange carries the PKCE verifier');
    assert(tokenCall?.form.get('client_id') === 'eightball', 'exchange names the client');

    // no callback params: no-op
    assert((await finishWorkbenchLoginFromCallback(exchangeDeps, '')) === false, 'empty search is a no-op callback');

    // state mismatch: throws, nothing stored
    const mismatchDeps = makeDeps([]).deps;
    await startWorkbenchLogin(mismatchDeps);
    await assertRejects(
        () => finishWorkbenchLoginFromCallback(mismatchDeps, '?code=code-1&state=wrong-state'),
        (e) => e instanceof Error && /did not match/.test(e.message),
        'state mismatch rejects',
    );
    assert(loadWorkbenchTokens(mismatchDeps) === null, 'state mismatch stores no session');

    // IdP denial redirect (error, no code): throws denial copy, clears PKCE state
    const denialDeps = makeDeps([]).deps;
    await startWorkbenchLogin(denialDeps);
    await assertRejects(
        () => finishWorkbenchLoginFromCallback(denialDeps, '?error=access_denied&state=whatever'),
        (e) => e instanceof Error && /denied \(access_denied\)/.test(e.message),
        'denial callback surfaces its own copy',
    );
    assert(loadWorkbenchTokens(denialDeps) === null, 'denial stores no session');

    // fresh token served without a network call
    const seenFresh: Seen[] = [];
    const freshDeps = makeDeps(seenFresh).deps;
    const freshAuthorize = new URL(await startWorkbenchLogin(freshDeps));
    await finishWorkbenchLoginFromCallback(
        freshDeps,
        `?code=c&state=${freshAuthorize.searchParams.get('state') ?? ''}`,
    );
    const callsBefore = seenFresh.length;
    const fresh = await getWorkbenchAccessToken(freshDeps);
    assert(Boolean(fresh), 'fresh access token returned');
    assert(seenFresh.length === callsBefore, 'fresh token needs no refresh call');

    // expiry triggers the refresh grant; stored tokens rotate
    const seenRefresh: Seen[] = [];
    const refreshDeps = makeDeps(seenRefresh).deps;
    refreshDeps.nowMs = () => NOW_MS + TWO_HOURS_MS;
    const refreshAuthorize = new URL(await startWorkbenchLogin(refreshDeps));
    // seed an expired session as if from an earlier sign-in
    refreshDeps.local?.setItem(
        'eightball.auth.tokens',
        JSON.stringify({ access: fakeJwt('tony'), refresh: 'rt-1', exp: NOW_SEC - 10 }),
    );
    const refreshed = await getWorkbenchAccessToken(refreshDeps);
    assert(Boolean(refreshed), 'expired session refreshes');
    assert(workbenchUsername(refreshDeps) === 'tony2', 'refreshed tokens replace the stored session');
    const refreshCall = seenRefresh.find((entry) => entry.form.get('grant_type') === 'refresh_token');
    assert(refreshCall?.form.get('refresh_token') === 'rt-1', 'refresh grant carries the stored refresh token');
    void refreshAuthorize;

    // failed refresh clears the session instead of serving a dead token
    const deadDeps = makeDeps([], { tokenStatus: 401 }).deps;
    deadDeps.local?.setItem(
        'eightball.auth.tokens',
        JSON.stringify({ access: fakeJwt('tony'), refresh: 'rt-dead', exp: NOW_SEC - 10 }),
    );
    assert((await getWorkbenchAccessToken(deadDeps)) === null, 'failed refresh returns no token');
    assert(loadWorkbenchTokens(deadDeps) === null, 'failed refresh clears the dead session');

    // logout clears locally and ends the server session (csrf + logout)
    const seenLogout: Seen[] = [];
    const logoutDeps = makeDeps(seenLogout).deps;
    logoutDeps.local?.setItem(
        'eightball.auth.tokens',
        JSON.stringify({ access: fakeJwt('tony'), refresh: 'rt-1', exp: NOW_SEC + TOKEN_LIFETIME_SEC }),
    );
    const ended = await logoutWorkbench(logoutDeps);
    assert(ended === true, 'server session ended on logout');
    assert(loadWorkbenchTokens(logoutDeps) === null, 'logout clears local tokens');
    assert(
        seenLogout.some((entry) => entry.path === '/user-api/csrf'),
        'logout fetches the csrf token first',
    );
    assert(
        seenLogout.some((entry) => entry.path === '/user-api/logout'),
        'logout posts to the identity logout',
    );

    // failed server logout keeps local tokens so sign-out can be retried
    const failLogoutDeps = makeDeps([], { logoutStatus: 500 }).deps;
    failLogoutDeps.local?.setItem(
        'eightball.auth.tokens',
        JSON.stringify({ access: fakeJwt('tony'), refresh: 'rt-1', exp: NOW_SEC + TOKEN_LIFETIME_SEC }),
    );
    assert((await logoutWorkbench(failLogoutDeps)) === false, 'failed server logout reports false');
    assert(loadWorkbenchTokens(failLogoutDeps) !== null, 'failed logout keeps local tokens for retry');
}
