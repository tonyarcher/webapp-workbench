// Instance probing (B1): identify a host's fediverse software and record
// what it reported, in probe order — the Lemmy/PieFed site leg first, then
// the well-known nodeinfo document, then the Mastodon instance API. The
// first leg that answers wins; nodeinfo also fills gaps (open
// registrations) when the Mastodon instance leg answers too. A host that
// answers nothing recognizable throws one ApiError naming every probe
// tried, so the settings UI can show exactly that. Probes never carry
// credentials: every request here is anonymous.
import { ApiError, apiGet, unexpectedResponse } from './lemmy';
import { lemmyCapabilities, mapLemmySite } from '../types';
import type { InstanceCapabilities, RawLemmySite, SiteResult, Software } from '../types';

const PROBE_TIMEOUT_MS = 15_000;
const NODEINFO_WELL_KNOWN_PATH = '/.well-known/nodeinfo';
const MASTODON_INSTANCE_PATH = '/api/v1/instance';
const LEMMY_SITE_PATH = '/api/v3/site';
const NODEINFO_REL_PREFIX = 'http://nodeinfo.diaspora.org/';
const NODEINFO_2_1_REL = 'http://nodeinfo.diaspora.org/2.1';
const STATUS_OK = 200;
const STATUS_NOT_FOUND = 404;

type FetchImpl = typeof fetch;

function assertSite(data: unknown, instance: string): { site_view: { site: RawLemmySite }; version?: string } {
    const siteView = (data as { site_view?: { site?: RawLemmySite } } | null)?.site_view;
    if (!siteView?.site) throw unexpectedResponse(instance, '/api/v3/site');
    return data as { site_view: { site: RawLemmySite }; version?: string };
}

export async function fetchSite(instance: string, fetchImpl: FetchImpl = fetch): Promise<SiteResult> {
    const data = assertSite(await apiGet(instance, '/api/v3/site', {}, fetchImpl), instance);

    // Step 1: legacy Lemmy (≤0.19.18) puts the version on site_view.site
    const legacyVersion = data.site_view.site.version ?? '';
    if (legacyVersion) {
        return {
            site: mapLemmySite(data.site_view.site),
            software: 'lemmy',
            capabilities: lemmyCapabilities('Lemmy', legacyVersion, data.site_view.site.registration_mode, [
                '/api/v3/site',
            ]),
        };
    }

    // Step 2: PieFed's own API is the only definitive software probe
    const detected = await detectSoftware(instance, fetchImpl);
    if (detected.software === 'piefed') {
        return {
            site: { ...mapLemmySite(data.site_view.site), version: detected.version },
            software: 'piefed',
            capabilities: lemmyCapabilities('PieFed', detected.version, data.site_view.site.registration_mode, [
                '/api/v3/site',
                '/api/alpha/site/version',
            ]),
        };
    }

    // Step 3: modern Lemmy (0.19.19+) and PieFed compat both expose the version
    // at the top level of the GetSite response; discriminate by version prefix
    // (Lemmy 0.x, PieFed 1.x).
    const topLevelVersion = typeof data.version === 'string' && data.version ? data.version : '';
    if (topLevelVersion.startsWith('0.')) {
        return {
            site: { ...mapLemmySite(data.site_view.site), version: topLevelVersion },
            software: 'lemmy',
            capabilities: lemmyCapabilities('Lemmy', topLevelVersion, data.site_view.site.registration_mode, [
                '/api/v3/site',
            ]),
        };
    }
    if (topLevelVersion.startsWith('1.')) {
        return {
            site: { ...mapLemmySite(data.site_view.site), version: topLevelVersion },
            software: 'piefed',
            capabilities: lemmyCapabilities('PieFed', topLevelVersion, data.site_view.site.registration_mode, [
                '/api/v3/site',
            ]),
        };
    }

    return {
        site: { ...mapLemmySite(data.site_view.site), version: topLevelVersion },
        software: 'unknown',
        capabilities: lemmyCapabilities('Unknown', topLevelVersion, data.site_view.site.registration_mode, [
            '/api/v3/site',
        ]),
    };
}

/**
 * Probe PieFed's own API endpoint — the only definitive software check.
 * Modern Lemmy and PieFed compat both expose a top-level version at
 * /api/v3/site, so the caller discriminates by version prefix after
 * this probe returns "unknown".
 */
async function detectSoftware(
    instance: string,
    fetchImpl: FetchImpl,
): Promise<{ software: Software; version: string }> {
    try {
        const data = (await apiGet(instance, '/api/alpha/site/version', {}, fetchImpl, null)) as {
            version?: string;
        } | null;
        if (data && typeof data.version === 'string' && data.version) {
            return { software: 'piefed', version: data.version };
        }
    } catch {
        // fall through
    }
    return { software: 'unknown', version: '' };
}

interface NodeinfoInfo {
    name: string;
    version: string;
    openRegistrations: boolean | null;
}

interface MastodonProbe {
    site: SiteResult['site'];
    capabilities: InstanceCapabilities;
}

function asRecord(data: unknown): Record<string, unknown> | null {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    return data as Record<string, unknown>;
}

function stringField(record: Record<string, unknown> | null | undefined, key: string): string | null {
    const value = record?.[key];
    return typeof value === 'string' && value ? value : null;
}

function numberField(record: Record<string, unknown> | null | undefined, key: string): number | null {
    const value = record?.[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function booleanField(record: Record<string, unknown> | null | undefined, key: string): boolean | null {
    const value = record?.[key];
    return typeof value === 'boolean' ? value : null;
}

/** Instance identity URL from a reported uri/host value, already-absolute values kept as-is. */
function instanceUrl(value: string | null, fallbackHost: string): string {
    if (!value) return `https://${fallbackHost}`;
    return value.startsWith('http://') || value.startsWith('https://') ? value : `https://${value}`;
}

/**
 * A nodeinfo href comes from the unadded host's own well-known document, so
 * it is untrusted input: only https (or http on loopback dev hosts) is
 * fetched, never another scheme a runtime might silently accept.
 */
function isSafeProbeHref(href: string): boolean {
    try {
        const url = new URL(href);
        if (url.protocol === 'https:') return true;
        const host = url.hostname;
        return url.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
    } catch {
        return false;
    }
}

/** Absolute-URL JSON fetch for the nodeinfo document the well-known link points at. */
async function fetchJsonUrl(url: string, fetchImpl: FetchImpl): Promise<unknown> {
    const response = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`probe GET ${url} answered ${response.status}`);
    return response.json();
}

async function probeNodeinfo(instance: string, fetchImpl: FetchImpl): Promise<NodeinfoInfo | null> {
    let wellKnown: unknown;
    try {
        wellKnown = await apiGet(instance, NODEINFO_WELL_KNOWN_PATH, {}, fetchImpl, null);
    } catch {
        return null;
    }
    const links = asRecord(wellKnown)?.['links'];
    if (!Array.isArray(links)) return null;
    const candidates = links
        .map((link) => asRecord(link))
        .filter((link) => typeof link?.['rel'] === 'string' && typeof link?.['href'] === 'string');
    const preferred =
        candidates.find((link) => link?.['rel'] === NODEINFO_2_1_REL) ??
        candidates.find((link) => String(link?.['rel']).startsWith(NODEINFO_REL_PREFIX));
    const href = stringField(preferred, 'href');
    if (!href || !isSafeProbeHref(href)) return null;
    let document: unknown;
    try {
        document = await fetchJsonUrl(href, fetchImpl);
    } catch {
        return null;
    }
    const software = asRecord(asRecord(document)?.['software']);
    const name = stringField(software, 'name');
    if (!name) return null;
    const info: NodeinfoInfo = {
        name,
        version: stringField(software, 'version') ?? '',
        openRegistrations: booleanField(asRecord(document), 'openRegistrations'),
    };
    return info;
}

function softwareFromNodeinfoName(name: string): Software {
    const lowered = name.toLowerCase();
    if (lowered === 'mastodon') return 'mastodon';
    if (lowered === 'lemmy') return 'lemmy';
    if (lowered === 'piefed') return 'piefed';
    return 'unknown';
}

function nodeinfoSiteResult(instance: string, info: NodeinfoInfo): SiteResult {
    const result: SiteResult = {
        site: {
            name: instance,
            actorId: `https://${instance}`,
            version: info.version,
            icon: null,
            description: null,
        },
        software: softwareFromNodeinfoName(info.name),
        capabilities: {
            softwareName: info.name,
            softwareVersion: info.version,
            streamingApiUrl: null,
            registrationOpen: info.openRegistrations,
            approvalRequired: null,
            maxPostCharacters: null,
            maxMediaAttachments: null,
            maxPollOptions: null,
            probedEndpoints: ['nodeinfo'],
        },
    };
    return result;
}

async function probeMastodonInstance(instance: string, fetchImpl: FetchImpl): Promise<MastodonProbe | null> {
    let data: unknown;
    try {
        data = await apiGet(instance, MASTODON_INSTANCE_PATH, {}, fetchImpl, null);
    } catch {
        return null;
    }
    const record = asRecord(data);
    const title = stringField(record, 'title');
    const version = stringField(record, 'version');
    if (!record || (!title && !version)) return null;
    const configuration = asRecord(record['configuration']);
    const statuses = asRecord(configuration?.['statuses']);
    const polls = asRecord(configuration?.['polls']);
    const media = asRecord(configuration?.['media_attachments']);
    const registration = asRecord(record['registration']);
    const urls = asRecord(record['urls']);
    const probe: MastodonProbe = {
        site: {
            name: title ?? instance,
            actorId: instanceUrl(stringField(record, 'uri'), instance),
            version: version ?? '',
            icon: stringField(record, 'thumbnail_url'),
            description: stringField(record, 'description'),
        },
        capabilities: {
            softwareName: 'Mastodon',
            softwareVersion: version ?? '',
            streamingApiUrl: stringField(urls, 'streaming_api'),
            registrationOpen: booleanField(registration, 'enabled') ?? booleanField(record, 'registrations'),
            approvalRequired: booleanField(registration, 'approval_required'),
            maxPostCharacters: numberField(statuses, 'max_characters'),
            maxMediaAttachments:
                numberField(statuses, 'max_media_attachments') ?? numberField(media, 'max_media_attachments'),
            maxPollOptions: numberField(polls, 'max_options'),
            probedEndpoints: [MASTODON_INSTANCE_PATH],
        },
    };
    return probe;
}

/** True when the Lemmy leg answered but not with a Lemmy-shaped site. */
function isNotLemmyShaped(error: unknown): boolean {
    return error instanceof ApiError && (error.status === STATUS_NOT_FOUND || error.status === STATUS_OK);
}

/**
 * Identify an instance's software and capabilities in probe order:
 * Lemmy/PieFed site leg, then nodeinfo, then the Mastodon instance API.
 * Throws an ApiError naming every probe tried when nothing answers.
 */
export async function probeInstanceSite(instance: string, fetchImpl: FetchImpl = fetch): Promise<SiteResult> {
    try {
        return await fetchSite(instance, fetchImpl);
    } catch (error) {
        // Only a definite "not a Lemmy-shaped site" (404, or a 200 whose body
        // is not a site) falls through to nodeinfo and the Mastodon instance
        // API. Transport failures, timeouts, and 5xx are the real diagnosis:
        // surface them unchanged instead of masking them behind a slow
        // three-leg probe and a generic identification error.
        if (!isNotLemmyShaped(error)) throw error;
    }
    const nodeinfo = await probeNodeinfo(instance, fetchImpl);
    const mastodon = await probeMastodonInstance(instance, fetchImpl);
    if (mastodon) {
        const probedEndpoints = nodeinfo
            ? ['nodeinfo', ...mastodon.capabilities.probedEndpoints]
            : mastodon.capabilities.probedEndpoints;
        const result: SiteResult = {
            site: mastodon.site,
            software: 'mastodon',
            capabilities: {
                ...mastodon.capabilities,
                registrationOpen: mastodon.capabilities.registrationOpen ?? nodeinfo?.openRegistrations ?? null,
                probedEndpoints,
            },
        };
        return result;
    }
    if (nodeinfo) return nodeinfoSiteResult(instance, nodeinfo);
    throw new ApiError(
        `Could not identify ${instance} as Lemmy, PieFed, or Mastodon. ` +
            `Tried: ${LEMMY_SITE_PATH}, nodeinfo (${NODEINFO_WELL_KNOWN_PATH}), ${MASTODON_INSTANCE_PATH}.`,
    );
}
