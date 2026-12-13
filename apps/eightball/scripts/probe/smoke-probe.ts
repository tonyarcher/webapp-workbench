// Instance probing smoke (B1): probe order across Lemmy, PieFed, nodeinfo,
// and Mastodon instance APIs, capability records, servers-store round-trip,
// and the Mastodon feed guard. Run via `tsx scripts/smoke.ts`.
import 'fake-indexeddb/auto';
import { deleteServer, getServer, putServer } from '../../src/db/servers';
import { ApiError } from '../../src/services/lemmy';
import { probeInstanceSite } from '../../src/services/probe';
import type { InstanceCapabilities, ServerRecord } from '../../src/types';
import { fetchPostPage } from '../../src/query/query-fetch';
import { assert, assertRejects } from '../smoke-helpers';

const OK_STATUS = 200;
const FIRST_CLIENT_ERROR_STATUS = 400;
const NOT_FOUND_STATUS = 404;
const SERVER_ERROR_STATUS = 500;
const MASTODON_VERSION = '4.3.2';
const MASTODON_MAX_CHARS = 500;
const MASTODON_MAX_POLL_OPTIONS = 4;

interface RouteResponse {
    status: number;
    body: unknown;
}

/** Routes by URL path suffix; records whether any request carried credentials. */
function routedFetch(
    routes: Record<string, RouteResponse>,
    seen: { paths: string[]; authorized: boolean },
): typeof fetch {
    const impl = async (
        input: unknown,
        init?: { headers?: Record<string, string> },
    ): Promise<{
        ok: boolean;
        status: number;
        json: () => Promise<unknown>;
    }> => {
        const url = String(input);
        seen.paths.push(url);
        if (init?.headers?.['Authorization']) seen.authorized = true;
        const path = new URL(url).pathname;
        const hit = Object.entries(routes).find(([suffix]) => path.endsWith(suffix));
        const status = hit ? hit[1].status : NOT_FOUND_STATUS;
        const body = hit ? hit[1].body : { error: 'not found' };
        return { ok: status < FIRST_CLIENT_ERROR_STATUS, status, json: async () => body };
    };
    return impl as unknown as typeof fetch;
}

function lemmySiteBody(version: string, registrationMode: string): RouteResponse {
    return {
        status: OK_STATUS,
        body: {
            site_view: {
                site: {
                    name: 'Lemmy Test',
                    actor_id: 'https://lemmy.example/',
                    version,
                    icon: null,
                    description: null,
                    registration_mode: registrationMode,
                },
            },
        },
    };
}

const NODEINFO_WELL_KNOWN: RouteResponse = {
    status: OK_STATUS,
    body: {
        links: [
            {
                rel: 'http://nodeinfo.diaspora.org/2.1',
                href: 'https://mast.example/nodeinfo/2.1',
            },
        ],
    },
};

function nodeinfoBody(name: string, version: string, openRegistrations: boolean): RouteResponse {
    return {
        status: OK_STATUS,
        body: { software: { name, version }, openRegistrations, usage: { users: {}, posts: {}, comments: {} } },
    };
}

const MASTODON_INSTANCE: RouteResponse = {
    status: OK_STATUS,
    body: {
        uri: 'mast.example',
        title: 'Mast Test',
        version: MASTODON_VERSION,
        urls: { streaming_api: 'wss://mast.example' },
        registrations: false,
        configuration: {
            statuses: { max_characters: MASTODON_MAX_CHARS },
            polls: { max_options: MASTODON_MAX_POLL_OPTIONS },
        },
    },
};

export async function runProbeTests(): Promise<void> {
    // Lemmy legacy host: capabilities describe the Lemmy leg of the probe.
    const lemmySeen = { paths: [] as string[], authorized: false };
    const lemmy = await probeInstanceSite(
        'lemmy.example',
        routedFetch({ '/api/v3/site': lemmySiteBody('0.19.18', 'Open') }, lemmySeen),
    );
    assert(lemmy.software === 'lemmy', 'legacy host detected as lemmy');
    assert(lemmy.capabilities.softwareName === 'Lemmy', 'lemmy capabilities name the software');
    assert(lemmy.capabilities.softwareVersion === '0.19.18', 'lemmy capabilities carry the version');
    assert(lemmy.capabilities.registrationOpen === true, 'lemmy Open registration mode maps to open');
    assert(lemmy.capabilities.probedEndpoints.includes('/api/v3/site'), 'lemmy probe records its endpoint');
    assert(!lemmySeen.authorized, 'probes send no credentials');

    // PieFed compat host: no legacy version, alpha version probe answers.
    const piefed = await probeInstanceSite(
        'piefed.example',
        routedFetch(
            {
                '/api/v3/site': lemmySiteBody('', 'RequireApplication'),
                '/api/alpha/site/version': { status: OK_STATUS, body: { version: '1.4.0' } },
            },
            { paths: [], authorized: false },
        ),
    );
    assert(piefed.software === 'piefed', 'alpha version probe detects piefed');
    assert(piefed.capabilities.approvalRequired === true, 'RequireApplication maps to approval required');

    // Mastodon host: lemmy endpoint 404s, nodeinfo and instance APIs answer.
    const mastodonSeen = { paths: [] as string[], authorized: false };
    const mastodon = await probeInstanceSite(
        'mast.example',
        routedFetch(
            {
                '/.well-known/nodeinfo': NODEINFO_WELL_KNOWN,
                '/nodeinfo/2.1': nodeinfoBody('mastodon', MASTODON_VERSION, false),
                '/api/v1/instance': MASTODON_INSTANCE,
            },
            mastodonSeen,
        ),
    );
    assert(mastodon.software === 'mastodon', 'mastodon host detected as mastodon');
    assert(mastodon.site.name === 'Mast Test', 'mastodon site name comes from the instance API');
    assert(mastodon.capabilities.streamingApiUrl === 'wss://mast.example', 'streaming URL recorded');
    assert(mastodon.capabilities.maxPostCharacters === MASTODON_MAX_CHARS, 'character limit recorded');
    assert(mastodon.capabilities.maxPollOptions === MASTODON_MAX_POLL_OPTIONS, 'poll limit recorded');
    assert(mastodon.capabilities.registrationOpen === false, 'closed registrations recorded');
    assert(
        mastodon.capabilities.probedEndpoints.includes('/api/v1/instance'),
        'mastodon probe records the instance endpoint',
    );
    assert(!mastodonSeen.authorized, 'mastodon probes send no credentials');

    // Nodeinfo-only Mastodon: instance API down, nodeinfo still identifies it.
    const nodeinfoOnly = await probeInstanceSite(
        'mast.example',
        routedFetch(
            {
                '/.well-known/nodeinfo': NODEINFO_WELL_KNOWN,
                '/nodeinfo/2.1': nodeinfoBody('mastodon', MASTODON_VERSION, true),
            },
            { paths: [], authorized: false },
        ),
    );
    assert(nodeinfoOnly.software === 'mastodon', 'nodeinfo-only mastodon still detected');
    assert(nodeinfoOnly.capabilities.registrationOpen === true, 'nodeinfo openRegistrations recorded');
    assert(nodeinfoOnly.capabilities.streamingApiUrl === null, 'missing streaming URL stays null');

    // Nodeinfo-only unknown software: name preserved, software stays unknown.
    const unknown = await probeInstanceSite(
        'shark.example',
        routedFetch(
            {
                '/.well-known/nodeinfo': {
                    status: OK_STATUS,
                    body: {
                        links: [
                            {
                                rel: 'http://nodeinfo.diaspora.org/2.1',
                                href: 'https://shark.example/nodeinfo/2.1',
                            },
                        ],
                    },
                },
                '/nodeinfo/2.1': nodeinfoBody('sharkey', '9.9.9', true),
            },
            { paths: [], authorized: false },
        ),
    );
    assert(unknown.software === 'unknown', 'unfamiliar nodeinfo software stays unknown');
    assert(unknown.capabilities.softwareName === 'sharkey', 'unknown software name preserved verbatim');
    assert(unknown.site.name === 'shark.example', 'nodeinfo-only site falls back to the host name');

    // Nothing answers: the error names what was tried.
    await assertRejects(
        () => probeInstanceSite('dead.example', routedFetch({}, { paths: [], authorized: false })),
        (e) =>
            e instanceof ApiError &&
            e.message.includes('/api/v3/site') &&
            e.message.includes('nodeinfo') &&
            e.message.includes('/api/v1/instance'),
        'unidentifiable host error names every probe tried',
    );

    // Capability records round-trip through the servers store; legacy records
    // written before the field existed still read back cleanly.
    const capabilities: InstanceCapabilities = mastodon.capabilities;
    const record: ServerRecord = {
        host: 'mast.example',
        name: 'Mast Test',
        software: 'mastodon',
        capabilities,
        addedAt: 1,
        lastUsedAt: 2,
    };
    await putServer(record);
    const loaded = await getServer('mast.example');
    assert(loaded?.capabilities?.maxPostCharacters === MASTODON_MAX_CHARS, 'capabilities round-trip through the store');
    const legacy: ServerRecord = {
        host: 'lemmy.example',
        name: 'Lemmy Test',
        software: 'lemmy',
        addedAt: 1,
        lastUsedAt: 2,
    };
    await putServer(legacy);
    const legacyLoaded = await getServer('lemmy.example');
    assert(legacyLoaded?.capabilities === undefined, 'legacy records without capabilities still load');
    await deleteServer('mast.example');
    await deleteServer('lemmy.example');

    // A Mastodon uri reported as a full URL stays a well-formed actor id.
    const fullUriBody = {
        ...(MASTODON_INSTANCE.body as Record<string, unknown>),
        uri: 'https://mast.example',
    };
    const fullUri = await probeInstanceSite(
        'mast.example',
        routedFetch({ '/api/v1/instance': { status: OK_STATUS, body: fullUriBody } }, { paths: [], authorized: false }),
    );
    assert(fullUri.site.actorId === 'https://mast.example', 'absolute mastodon uri is not double-prefixed');

    // A nodeinfo href with a non-http(s) scheme is never fetched.
    const evilSeen = { paths: [] as string[], authorized: false };
    await assertRejects(
        () =>
            probeInstanceSite(
                'evil.example',
                routedFetch(
                    {
                        '/.well-known/nodeinfo': {
                            status: OK_STATUS,
                            body: {
                                links: [{ rel: 'http://nodeinfo.diaspora.org/2.1', href: 'javascript:alert(1)' }],
                            },
                        },
                    },
                    evilSeen,
                ),
            ),
        (e) => e instanceof ApiError && e.message.includes('Could not identify'),
        'non-http(s) nodeinfo href is rejected, not fetched',
    );
    assert(
        !evilSeen.paths.some((path) => path.startsWith('javascript:')),
        'javascript nodeinfo href was never requested',
    );

    // Plain-http nodeinfo hrefs are allowed only on loopback (dev hosts).
    const loopback = await probeInstanceSite(
        'mast.example',
        routedFetch(
            {
                '/.well-known/nodeinfo': {
                    status: OK_STATUS,
                    body: {
                        links: [
                            {
                                rel: 'http://nodeinfo.diaspora.org/2.1',
                                href: 'http://127.0.0.1/nodeinfo/2.1',
                            },
                        ],
                    },
                },
                '/nodeinfo/2.1': nodeinfoBody('mastodon', MASTODON_VERSION, true),
            },
            { paths: [], authorized: false },
        ),
    );
    assert(loopback.software === 'mastodon', 'loopback http nodeinfo href is fetched');

    const plainHttpSeen = { paths: [] as string[], authorized: false };
    await assertRejects(
        () =>
            probeInstanceSite(
                'mast.example',
                routedFetch(
                    {
                        '/.well-known/nodeinfo': {
                            status: OK_STATUS,
                            body: {
                                links: [
                                    {
                                        rel: 'http://nodeinfo.diaspora.org/2.1',
                                        href: 'http://mast.example/nodeinfo/2.1',
                                    },
                                ],
                            },
                        },
                    },
                    plainHttpSeen,
                ),
            ),
        (e) => e instanceof ApiError && e.message.includes('Could not identify'),
        'non-loopback http nodeinfo href is rejected',
    );
    assert(
        !plainHttpSeen.paths.some((path) => path === 'http://mast.example/nodeinfo/2.1'),
        'non-loopback http nodeinfo href was never requested',
    );

    // A 5xx from the Lemmy leg is the diagnosis: no fallthrough probes run.
    const serverErrorSeen = { paths: [] as string[], authorized: false };
    await assertRejects(
        () =>
            probeInstanceSite(
                'broken.example',
                routedFetch(
                    { '/api/v3/site': { status: SERVER_ERROR_STATUS, body: { error: 'boom' } } },
                    serverErrorSeen,
                ),
            ),
        (e) => e instanceof ApiError && e.status === SERVER_ERROR_STATUS,
        'lemmy-leg 5xx surfaces unchanged',
    );
    assert(serverErrorSeen.paths.length === 1, 'no fallthrough probes after a lemmy-leg 5xx');

    // Anonymous Mastodon home is an honest sign-in error (B2 provider,
    // B3 login), never a Lemmy-shaped request at a Mastodon host.
    await assertRejects(
        () =>
            fetchPostPage(
                {
                    instance: 'mast.example',
                    feedType: 'Subscribed',
                    sort: 'Hot',
                    software: 'mastodon',
                    nsfwFilter: 'Include',
                    auth: '',
                },
                1,
            ),
        (e) => e instanceof ApiError && e.message.includes('sign-in'),
        'anonymous mastodon home explains sign-in is required',
    );

    console.log('probe.ts: all assertions passed');
}
