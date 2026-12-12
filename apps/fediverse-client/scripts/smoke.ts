// fediverse-client smoke: mocked-fetch Mastodon OAuth sequence (register,
// authorize URL, exchange, credential verification, denial/expiry,
// revocation) and raw timeline paging. Run via `tsx scripts/smoke.ts`.
import {
    MastodonApiError,
    beginMastodonOAuth,
    buildAuthorizeUrl,
    completeMastodonOAuth,
    fetchMastodonTimeline,
    oauthDenialMessage,
    oauthRedirectUri,
    revokeMastodonToken,
} from '../src/index.ts';
import type { MastodonAppRegistration } from '../src/index.ts';

const OK_STATUS = 200;
const UNAUTHORIZED_STATUS = 401;
const INSTANCE = 'mast.example';
const SECRET_TOKEN = 'secret-access-token-value';
const CLIENT_SECRET = 'secret-client-value';
const APP_NAME = 'Eightball';
const APP_WEBSITE = 'https://example.com';
const REDIRECT_URI = 'https://app.example/eightball/oauth-callback.html';

function assert(cond: unknown, msg: string): void {
    if (!cond) throw new Error(`FAIL: ${msg}`);
}

interface SeenRequest {
    url: string;
    authorize: string | null;
    method: string;
    body: Record<string, unknown>;
}

interface RouteOptions {
    tokenStatus?: number;
    credentialsStatus?: number;
}

function routedFetch(seen: SeenRequest[], options: RouteOptions = {}): typeof fetch {
    const impl = async (input: unknown, init?: RequestInit): Promise<Response> => {
        const url = String(input);
        const parsed = new URL(url);
        const method = init?.method ?? 'GET';
        let body: Record<string, unknown> = {};
        if (init?.body) {
            const rawBody = String(init.body);
            body = rawBody.startsWith('{')
                ? (JSON.parse(rawBody) as Record<string, unknown>)
                : Object.fromEntries(new URLSearchParams(rawBody));
        }
        const headers = new Headers(init?.headers as Record<string, string> | undefined);
        seen.push({ url, authorize: headers.get('Authorization'), method, body });
        let payload: unknown = {};
        let status = OK_STATUS;
        if (parsed.pathname === '/api/v1/apps') {
            payload = { client_id: 'client-1', client_secret: CLIENT_SECRET };
        } else if (parsed.pathname === '/oauth/token') {
            status = options.tokenStatus ?? OK_STATUS;
            payload = status === OK_STATUS ? { access_token: SECRET_TOKEN } : { error: 'invalid_grant' };
        } else if (parsed.pathname === '/api/v1/accounts/verify_credentials') {
            status = options.credentialsStatus ?? OK_STATUS;
            payload =
                status === OK_STATUS ? { acct: 'alice@mast.example', username: 'alice' } : { error: 'invalid_token' };
        } else if (parsed.pathname.startsWith('/api/v1/timelines/')) {
            payload = [
                {
                    id: '102',
                    content: '<p>b</p>',
                    created_at: '2026-03-01T00:00:00Z',
                    account: { username: 'bob', acct: 'bob@mast.example', url: 'https://mast.example/@bob' },
                },
                {
                    id: '101',
                    content: '<p>a</p>',
                    created_at: '2026-03-01T00:00:00Z',
                    account: { username: 'alice', acct: 'alice@mast.example', url: 'https://mast.example/@alice' },
                },
            ];
        }
        return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
    };
    return impl as unknown as typeof fetch;
}

const baseRegistration: MastodonAppRegistration = {
    instance: INSTANCE,
    clientId: 'client-1',
    clientSecret: CLIENT_SECRET,
    redirectUri: REDIRECT_URI,
    registeredAt: 1,
};

async function main(): Promise<void> {
    assert(oauthRedirectUri('https://app.example/eightball/') === REDIRECT_URI, 'redirect uri from app root');
    assert(
        oauthRedirectUri('https://app.example/eightball/#/settings') === REDIRECT_URI,
        'redirect uri ignores hash route',
    );
    assert(
        oauthRedirectUri('http://localhost:5173/') === 'http://localhost:5173/oauth-callback.html',
        'redirect uri at dev root',
    );

    const seen: SeenRequest[] = [];
    const begun = await beginMastodonOAuth(INSTANCE, REDIRECT_URI, APP_NAME, APP_WEBSITE, null, routedFetch(seen));
    assert(seen.length === 1, 'begin registers exactly once');
    assert(new URL(seen[0]!.url).pathname === '/api/v1/apps', 'registration hits /api/v1/apps');
    assert(seen[0]!.method === 'POST', 'registration is a POST');
    assert(seen[0]!.body['client_name'] === APP_NAME, 'registration names the app');
    assert(seen[0]!.body['redirect_uris'] === REDIRECT_URI, 'registration carries the callback uri');
    assert(String(seen[0]!.body['scopes']).includes('push'), 'registration requests the push scope');
    assert(begun.registration.clientSecret === CLIENT_SECRET, 'registration stores the client secret');
    const authorize = new URL(begun.authorizeUrl);
    assert(authorize.origin === `https://${INSTANCE}`, 'authorize url is on the instance');
    assert(authorize.pathname === '/oauth/authorize', 'authorize url path');
    assert(authorize.searchParams.get('response_type') === 'code', 'authorize asks for a code');
    assert(String(authorize.searchParams.get('scope')).includes('push'), 'authorize requests the push scope');
    assert(authorize.searchParams.get('state') === begun.state, 'authorize carries the round-trip state');

    const seenCached: SeenRequest[] = [];
    const begunCached = await beginMastodonOAuth(
        INSTANCE,
        REDIRECT_URI,
        APP_NAME,
        APP_WEBSITE,
        begun.registration,
        routedFetch(seenCached),
    );
    assert(seenCached.length === 0, 'cached registration skips re-registering');
    assert(begunCached.registration === begun.registration, 'cached registration reused verbatim');
    assert(buildAuthorizeUrl(baseRegistration, 'state-1').includes('state=state-1'), 'authorize url embeds state');

    const seenComplete: SeenRequest[] = [];
    const session = await completeMastodonOAuth(baseRegistration, 'code-123', routedFetch(seenComplete));
    assert(session.accessToken === SECRET_TOKEN, 'completed session carries the access token');
    assert(session.username === 'alice@mast.example', 'session username is the verified acct');
    assert(new URL(seenComplete[0]!.url).pathname === '/oauth/token', 'exchange hits /oauth/token first');
    assert(seenComplete[0]!.body['grant_type'] === 'authorization_code', 'exchange is an authorization_code grant');
    assert(seenComplete[1]!.authorize === `Bearer ${SECRET_TOKEN}`, 'verification sends the minted token');

    const seenExpired: SeenRequest[] = [];
    let expiredMessage = '';
    try {
        await completeMastodonOAuth(
            baseRegistration,
            'code-123',
            routedFetch(seenExpired, { credentialsStatus: UNAUTHORIZED_STATUS }),
        );
        throw new Error('FAIL: expired token must not produce a session');
    } catch (e) {
        expiredMessage = e instanceof Error ? e.message : String(e);
        assert(e instanceof MastodonApiError && e.status === UNAUTHORIZED_STATUS, 'expired token keeps 401 status');
    }
    assert(/sign in again/i.test(expiredMessage), 'expired token surfaces a re-auth prompt');
    assert(!expiredMessage.includes(SECRET_TOKEN), 'expired token error never contains the token value');

    const seenDenied: SeenRequest[] = [];
    let deniedOk = false;
    try {
        await completeMastodonOAuth(baseRegistration, 'bad-code', routedFetch(seenDenied, { tokenStatus: 400 }));
    } catch (e) {
        deniedOk =
            e instanceof MastodonApiError && !e.message.includes(SECRET_TOKEN) && !e.message.includes(CLIENT_SECRET);
    }
    assert(deniedOk, 'denied exchange rejects without leaking secrets');

    const denial = oauthDenialMessage(INSTANCE, 'access_denied');
    assert(/denied|cancelled/i.test(denial), 'denial copy names the denial');
    assert(denial !== expiredMessage, 'denial and expiry copy differ');

    const seenRevoke: SeenRequest[] = [];
    await revokeMastodonToken(baseRegistration, SECRET_TOKEN, routedFetch(seenRevoke));
    assert(new URL(seenRevoke[0]!.url).pathname === '/oauth/revoke', 'revoke hits /oauth/revoke');
    assert(seenRevoke[0]!.body['token'] === SECRET_TOKEN, 'revoke carries the token to revoke');

    // raw timeline: cursor paging over wire statuses
    const seenTimeline: SeenRequest[] = [];
    const page = await fetchMastodonTimeline(
        { instance: INSTANCE, kind: 'home', limit: 2, auth: SECRET_TOKEN },
        routedFetch(seenTimeline),
    );
    assert(page.statuses.length === 2, 'timeline returns both statuses');
    assert(page.statuses[0]?.account.acct === 'bob@mast.example', 'timeline statuses are raw wire shapes');
    assert(page.nextMaxId === '101', 'full page exposes the last id as cursor');
    assert(
        new URL(seenTimeline[0]!.url).pathname === '/api/v1/timelines/home',
        'home kind hits the home timeline path',
    );
    assert(seenTimeline[0]!.authorize === `Bearer ${SECRET_TOKEN}`, 'timeline sends the access token');

    console.log('fediverse-client smoke: all assertions passed');
}

void main().catch((e) => {
    console.error(e);
    throw e;
});
