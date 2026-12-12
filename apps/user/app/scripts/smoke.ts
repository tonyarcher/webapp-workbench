import {
    csrfUrl,
    fediverseConfigUrl,
    fediverseStartUrl,
    healthzUrl,
    isCsrfError,
    isHealthOk,
    loginTotpUrl,
    loginUrl,
    meUrl,
    passkeyLoginBeginUrl,
    passkeyRegisterBeginUrl,
    readBackupCodes,
    readCsrf,
    readErr,
    readFediverseConfig,
    readFediverseStart,
    adminAppAccessUrl,
    appAccessUrl,
    readAdminGrants,
    readAppAccess,
    readMe,
    readPasskeyBegin,
    readTotpBegin,
    safeAuthorizeUrl,
    totpBeginUrl,
    totpRequired,
    USER_API_PREFIX,
} from '../src/services/api.ts';
import { returnPathFromSearch, safeReturnPath } from '../src/services/return-path.ts';
import {
    fediverseErrorMessage,
    fediverseLanding,
    loadFediverse,
    submitFediverse,
} from '../src/web-components/app-shell/app-shell-fediverse.ts';
import type { FediverseHost } from '../src/web-components/app-shell/app-shell-fediverse.ts';
import { b64urlRoundTrip } from '../src/services/webauthn.ts';

const PINNED_AUTHORIZE_PATH_LENGTH = 287;
const OVERLONG_RETURN_PATH_REPEAT = 2000;
const TRAVERSAL_RETURN_PATH_REPEAT = 500;
const NEAR_LIMIT_RETURN_PATH_REPEAT = 400;

function assert(cond: boolean, msg: string): asserts cond {
    if (!cond) throw new Error(`FAIL: ${msg}`);
    console.log(`ok: ${msg}`);
}

assert(USER_API_PREFIX === '/user-api', 'api prefix is origin-absolute');
assert(healthzUrl() === '/user-api/healthz', 'healthz url');
assert(csrfUrl() === '/user-api/csrf', 'csrf url');
assert(loginUrl() === '/user-api/login', 'login url');
assert(meUrl() === '/user-api/me', 'me url');
assert(isHealthOk({ ok: true }), 'health body ok');
assert(!isHealthOk({ ok: false }), 'health body not ok');
assert(readCsrf({ csrf: 'tok' }) === 'tok', 'csrf token');
assert(readCsrf({ csrf: '' }) === null, 'empty csrf');
assert(readMe({ id: '1', username: 'alice' })?.username === 'alice', 'me body');
assert(readMe({ id: '1', username: 'alice', totpEnabled: true })?.totpEnabled === true, 'me totp');
assert(readMe({ ok: true }) === null, 'me rejects health');
assert(appAccessUrl('schema-docs') === '/user-api/me/access?app=schema-docs', 'access url');
assert(adminAppAccessUrl() === '/user-api/admin/app-access', 'admin url');
assert(readAppAccess({ app: 'schema-docs', role: 'viewer' })?.role === 'viewer', 'access body');
assert(readAppAccess({ app: 'schema-docs' }) === null, 'access rejects partial');
assert(
    readAdminGrants([{ id: '1', username: 'alice', app: 'schema-docs', role: 'admin' }])?.length === 1,
    'grants body',
);
assert(readAdminGrants([{ id: '1', username: 'alice' }]) === null, 'grants rejects partial row');
assert(readAdminGrants({}) === null, 'grants rejects non-array');
assert(totpRequired({ totpRequired: true }), 'totp required flag');
assert(loginTotpUrl() === '/user-api/login/totp', 'login totp url');
assert(totpBeginUrl() === '/user-api/totp/begin', 'totp begin url');
assert(readTotpBegin({ secret: 'ABC', otpauth: 'otpauth://x' })?.secret === 'ABC', 'totp begin');
assert(readBackupCodes({ backupCodes: ['AAAA'] })?.[0] === 'AAAA', 'backup codes');
assert(passkeyRegisterBeginUrl() === '/user-api/passkey/register/begin', 'passkey register begin');
assert(passkeyLoginBeginUrl() === '/user-api/passkey/login/begin', 'passkey login begin');
assert(readPasskeyBegin({ requestId: 'r', options: { publicKey: {} } })?.requestId === 'r', 'passkey begin');
assert(fediverseConfigUrl() === '/user-api/external/fediverse/config', 'fediverse config url');
assert(fediverseStartUrl() === '/user-api/external/fediverse/start', 'fediverse start url');
assert(readFediverseConfig({ enabled: true }) === true, 'fediverse config on');
assert(readFediverseConfig({ enabled: false }) === false, 'fediverse config off');
assert(readFediverseConfig({}) === false, 'fediverse config missing');
assert(readFediverseConfig(null) === false, 'fediverse config null');
assert(
    readFediverseStart({ authorizeUrl: 'https://mastodon.social/oauth/authorize?x=1' }) ===
        'https://mastodon.social/oauth/authorize?x=1',
    'fediverse start url read',
);
assert(readFediverseStart({}) === null, 'fediverse start missing');
assert(readFediverseStart({ authorizeUrl: '' }) === null, 'fediverse start empty');
// The browser is the last line of defence: only https, or http to loopback.
assert(
    safeAuthorizeUrl('https://mastodon.social/oauth/authorize?x=1') === 'https://mastodon.social/oauth/authorize?x=1',
    'authorize https allowed',
);
assert(
    safeAuthorizeUrl('http://localhost:3000/oauth/authorize') === 'http://localhost:3000/oauth/authorize',
    'authorize loopback allowed',
);
assert(safeAuthorizeUrl('http://10.0.0.63/oauth/authorize') === null, 'authorize lan http refused');
assert(safeAuthorizeUrl('/user-api/external/fediverse/callback') === null, 'authorize relative refused');
assert(safeAuthorizeUrl('javascript:alert(1)') === null, 'authorize scheme refused');
assert(safeAuthorizeUrl('') === null, 'authorize empty refused');
assert(safeAuthorizeUrl(null) === null, 'authorize null refused');

// The shell helpers behind the fediverse control. Pure except for the fetch
// and location seams, which are stubbed here the way the e2e stubs the API.
assert(fediverseErrorMessage('host').includes('instance name'), 'fediverse host error');
assert(fediverseErrorMessage('state').includes('expired'), 'fediverse state error');
assert(fediverseErrorMessage('remote').includes('reach'), 'fediverse remote error');
assert(fediverseErrorMessage('denied').includes('did not approve'), 'fediverse denied error');
assert(fediverseErrorMessage('disabled').includes('not available'), 'fediverse disabled error');
assert(fediverseErrorMessage('bogus').includes('failed'), 'fediverse unknown error');
assert(fediverseLanding('') === null, 'plain visit has no landing');
assert(fediverseLanding('?return=/times-up/') === null, 'plain return has no landing');
assert(fediverseLanding('?fediverse_totp=1')?.view === 'totp', 'totp callback lands on the code prompt');
const landingErr = fediverseLanding('?fediverse_error=remote&return=/times-up/');
assert(landingErr?.view === 'form', 'error callback lands on the form');
assert(
    landingErr !== null && landingErr.view === 'form' && landingErr.error.includes('reach'),
    'error callback carries a fixed message',
);
assert(fediverseLanding('?fediverse_totp=1&fediverse_error=denied')?.view === 'form', 'an error wins over a totp flag');

const signal = new AbortController().signal;
const realFetch = globalThis.fetch;
async function withFetch(
    stub: (url: string | URL | Request) => Promise<Response>,
    body: () => Promise<void> | void,
): Promise<void> {
    globalThis.fetch = stub as typeof fetch;
    try {
        await body();
    } finally {
        globalThis.fetch = realFetch;
    }
}
function jsonResponse(ok: boolean, payload: unknown): Response {
    return { ok, json: async () => payload } as Response;
}
await withFetch(
    async () => jsonResponse(true, { enabled: true }),
    async () => {
        assert((await loadFediverse(signal)) === true, 'fediverse offered');
    },
);
await withFetch(
    async () => jsonResponse(true, {}),
    async () => {
        assert((await loadFediverse(signal)) === false, 'fediverse config without flag');
    },
);
await withFetch(
    async () => jsonResponse(false, {}),
    async () => {
        assert((await loadFediverse(signal)) === false, 'fediverse http error hides the control');
    },
);
await withFetch(
    async () => {
        throw new Error('down');
    },
    async () => {
        assert((await loadFediverse(signal)) === false, 'fediverse network error hides the control');
    },
);

let assigned: string | null = null;
globalThis.location = {
    assign: (url: string): void => {
        assigned = url;
    },
} as unknown as Location;
function fediverseTestHost(
    result: { ok: boolean; body: unknown } | 'throw',
    connected = true,
): FediverseHost & { failed: boolean; renders: number; posted: unknown } {
    const host = {
        csrf: 'test-csrf',
        returnTo: '/times-up/',
        busy: false,
        error: '',
        isConnected: connected,
        failed: false,
        renders: 0,
        posted: null as unknown,
        render(): void {
            host.renders += 1;
        },
        failNetwork(): void {
            host.failed = true;
            host.busy = false;
            host.error = 'network error';
            host.render();
        },
        postJson(url: string, payload: unknown): Promise<{ ok: boolean; body: unknown }> {
            assert(url === fediverseStartUrl(), 'fediverse posts to start');
            host.posted = payload;
            if (result === 'throw') throw new Error('down');
            return Promise.resolve(result);
        },
    };
    return host;
}
assigned = null;
await submitFediverse(
    fediverseTestHost({ ok: true, body: { authorizeUrl: 'https://mastodon.social/oauth/authorize?x=1' } }),
    'mastodon.social',
    signal,
);
assert(assigned === 'https://mastodon.social/oauth/authorize?x=1', 'fediverse follows the authorize url');
await submitFediverse(fediverseTestHost({ ok: true, body: {} }), 'mastodon.social', signal);
assert(assigned === 'https://mastodon.social/oauth/authorize?x=1', 'fediverse missing url assigns nothing');
{
    const host = fediverseTestHost({ ok: false, body: { err: { type: 'x', message: 'bad host' } } });
    await submitFediverse(host, 'mastodon.social', signal);
    assert(host.error === 'bad host', 'fediverse start failure surfaces');
    assert(host.busy === false, 'fediverse failure releases the form');
}
{
    const host = fediverseTestHost('throw');
    await submitFediverse(host, 'mastodon.social', signal);
    assert(host.failed && host.error === 'network error', 'fediverse network failure');
}
{
    assigned = null;
    await submitFediverse(
        fediverseTestHost({ ok: true, body: { authorizeUrl: 'https://mastodon.social/oauth/authorize?x=1' } }, false),
        'mastodon.social',
        signal,
    );
    assert(assigned === null, 'torn-down shell assigns nothing');
}
assert(b64urlRoundTrip('YQ') === 'YQ', 'b64url roundtrip');
assert(
    readErr({ err: { type: 'unauthorized', message: 'invalid credentials' } }) === 'invalid credentials',
    'err message',
);
assert(isCsrfError({ err: { type: 'csrf', message: 'csrf token mismatch' } }), 'csrf rejection detected');
assert(!isCsrfError({ err: { type: 'unauthorized', message: 'invalid credentials' } }), 'auth error is not csrf');
assert(!isCsrfError({ ok: true }), 'health body is not csrf');
assert(!isCsrfError(null), 'null body is not csrf');
assert(safeReturnPath('/fitness/') === '/fitness/', 'return path ok');
assert(safeReturnPath('//evil.example') === null, 'return path protocol-relative');
assert(safeReturnPath('https://evil.example/') === null, 'return path absolute');
assert(returnPathFromSearch('?return=/times-up/') === '/times-up/', 'search return');
assert(returnPathFromSearch('?return=https://evil.example') === null, 'search rejects host');

// A real OAuth authorize return path, captured from the log viewer's sign-in.
// It measured 287 characters, over the old 256 cap, so it was rejected and the
// browser was left signed in with nowhere to go back to. The existing cases
// above are all short, which is why that went unnoticed. Length is the axis
// that regressed, so it is the axis pinned here.
const AUTHORIZE_RETURN =
    '/user-api/oauth/authorize?client_id=grafana&code_challenge=oJLiYoZVdPOE5_M60eZaVHeXv1AT4AK5aFicqmNSlfA' +
    '&code_challenge_method=S256&redirect_uri=http%3A%2F%2F10.0.0.63%2Flogs%2Flogin%2Fgeneric_oauth' +
    '&response_type=code&scope=user%3Aemail&state=gmV20Y_-aAJwC69j8fpOy1xCKggjG6UcTBZ5_2blzXY%3D';
assert(AUTHORIZE_RETURN.length === PINNED_AUTHORIZE_PATH_LENGTH, 'the pinned authorize path is the measured length');
assert(safeReturnPath(AUTHORIZE_RETURN) === AUTHORIZE_RETURN, 'a full oauth authorize return path survives');
assert(
    returnPathFromSearch(`?return=${encodeURIComponent(AUTHORIZE_RETURN)}`) === AUTHORIZE_RETURN,
    'oauth authorize return path survives the search round trip',
);
// The bound is still real, and a hostile path that is merely long is still refused.
assert(safeReturnPath(`/${'a'.repeat(OVERLONG_RETURN_PATH_REPEAT)}`) === null, 'over-long return path still rejected');
// Raising the cap must not have weakened the open-redirect defence. Dot segments
// and an embedded '//' are accepted by the shape checks, because a '/'-prefixed
// value is a PATH against the current origin rather than a protocol-relative
// URL, so the thing worth asserting is where the browser actually lands.
const traversal = safeReturnPath(`/${'a'.repeat(TRAVERSAL_RETURN_PATH_REPEAT)}/../..//evil.example`);
assert(traversal !== null, 'long path with dot segments is accepted');
assert(
    new URL(traversal as string, 'http://localhost/auth/').origin === 'http://localhost',
    'a long path cannot smuggle an off-site target',
);
// The shapes that really are off-site stay rejected at any length.
assert(
    safeReturnPath(`/${'a'.repeat(NEAR_LIMIT_RETURN_PATH_REPEAT)}//evil.example`)?.startsWith('//') === false,
    'no protocol-relative',
);
assert(
    safeReturnPath(`/${'a'.repeat(NEAR_LIMIT_RETURN_PATH_REPEAT)}/https://evil.example`) === null,
    'no embedded absolute url',
);
// A real backslash, so the test exercises the check rather than a template
// literal swallowing it: `\e` is just `e` in TypeScript.
assert(safeReturnPath(`/${'a'.repeat(NEAR_LIMIT_RETURN_PATH_REPEAT)}/\\evil.example`) === null, 'no backslash escape');
assert(safeReturnPath('/\\evil.example') === null, 'no leading backslash escape');

console.log('user-web smoke ok');
