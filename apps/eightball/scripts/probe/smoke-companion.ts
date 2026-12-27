// Companion negotiation smoke (S7 settings-sync): absent / present /
// feature-mismatched probes land on the documented states, settings
// fetch/put carry the workbench token + version header, and the payload
// contract holds — only Settings fields ever leave the client, and synced
// documents are sanitized down to those fields on the way in.
// Run via `tsx scripts/smoke.ts`.
import {
    fetchSyncedSettings,
    hasSettingsSync,
    probeCompanion,
    putSyncedSettings,
    hasWireSignals,
    rankWireCandidates,
    submitWireSignals,
    sanitizeSyncedSettings,
    sanitizeWireSources,
    sanitizeWireWeights,
    settingsPayload,
} from '../../src/services/workbench/companion';
import { DEFAULT_SETTINGS } from '../../src/types';
import { assert } from '../smoke-helpers';

const HTTP_OK_STATUS = 200;
const JUNK_SOURCE_ENTRY = 42;
const TOKEN = 'workbench-token-value';
const BASE = 'https://thinkpad.lan/eightball/api';

interface Seen {
    url: string;
    headers: Headers;
    method: string;
    body: string;
}

function routedFetch(seen: Seen[], route: (url: URL) => { status: number; body: unknown }): typeof fetch {
    const impl = async (input: unknown, init?: RequestInit): Promise<Response> => {
        const url = new URL(String(input));
        seen.push({
            url: String(input),
            headers: new Headers(init?.headers as Record<string, string> | undefined),
            method: init?.method ?? 'GET',
            body: init?.body ? String(init.body) : '',
        });
        const { status, body } = route(url);
        return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    };
    return impl as unknown as typeof fetch;
}

const failingFetch = (async (): Promise<Response> => {
    throw new TypeError('network down');
}) as unknown as typeof fetch;

export async function runCompanionTests(): Promise<void> {
    // absent companion: probe reports unavailable, never throws
    const absent = await probeCompanion({ base: BASE, fetchImpl: failingFetch });
    assert(absent.available === false, 'absent companion probes unavailable');
    assert(hasSettingsSync(absent) === false, 'absent companion has no settings sync');

    // present but feature-mismatched (older companion): no sync
    const seenMismatch: Seen[] = [];
    const mismatchFetch = routedFetch(seenMismatch, () => ({
        status: HTTP_OK_STATUS,
        body: { service: 'eightball-api', version: '0.0.1', features: [] },
    }));
    const mismatch = await probeCompanion({ base: BASE, fetchImpl: mismatchFetch });
    assert(mismatch.available === true, 'mismatched companion is reachable');
    assert(mismatch.version === '0.0.1', 'probe reports the companion version');
    assert(hasSettingsSync(mismatch) === false, 'feature-mismatched companion does not enable sync');
    assert(seenMismatch[0]?.url === `${BASE}/capabilities`, 'probe hits the capabilities endpoint');
    assert(seenMismatch[0]?.headers.get('Authorization') === null, 'probe sends no credentials');

    // present with settings-sync
    const seenProbe: Seen[] = [];
    const probeFetch = routedFetch(seenProbe, () => ({
        status: HTTP_OK_STATUS,
        body: { service: 'eightball-api', version: '0.1.0', features: ['settings-sync'] },
    }));
    const present = await probeCompanion({ base: BASE, fetchImpl: probeFetch });
    assert(hasSettingsSync(present) === true, 'settings-sync feature enables sync');
    assert(
        hasWireSignals({ available: true, features: ['wire-signals'], version: '0.1.0' }) === true,
        'wire-signals feature detected',
    );
    assert(hasWireSignals(present) === false, 'older companion lacks wire-signals');

    // payload contract: only Settings fields, never credential-shaped extras
    const payload = settingsPayload({ ...DEFAULT_SETTINGS, instance: 'lemmy.ml' });
    assert(
        Object.keys(payload).sort().join(',') ===
            'communitySort,communityType,feedType,instance,nsfwFilter,postSort,viewMode',
        'payload carries exactly the Settings fields',
    );
    assert(!JSON.stringify(payload).includes(TOKEN), 'payload never contains the workbench token');

    // sanitize: unknown keys dropped, bad types fall back to defaults
    const sanitized = sanitizeSyncedSettings({
        instance: 'piefed.social',
        feedType: 'Local',
        jwt: 'should-not-survive',
        password: 'should-not-survive',
        postSort: 42,
        viewMode: 'scroll',
        theme: 'oled',
    });
    assert(sanitized.instance === 'piefed.social', 'valid synced instance survives');
    assert(sanitized.feedType === 'Local', 'valid synced feed type survives');
    assert(sanitized.postSort === DEFAULT_SETTINGS.postSort, 'non-string synced field falls back to default');
    assert(sanitized.viewMode === 'scroll', 'valid synced view mode survives');
    assert(sanitized.theme === 'oled', 'oled theme survives synced settings sanitization');
    assert(!('jwt' in sanitized), 'credential-shaped keys never enter local settings');

    // W2 weights: clamped per field, handSize within 5-9, junk falls back
    const clamped = sanitizeWireWeights({ timesUp: 150, hotness: -5, handSize: 99, chaos: 'wild' });
    const WEIGHT_MAX = 100;
    const HAND_SIZE_MAX = 9;
    const DEFAULT_CHAOS = 30;
    assert(clamped?.timesUp === WEIGHT_MAX, 'wire weight clamps to 100');
    assert(clamped?.hotness === 0, 'wire weight clamps to 0');
    assert(clamped?.handSize === HAND_SIZE_MAX, 'handSize clamps to the 5-9 range');
    assert(
        clamped?.chaos === DEFAULT_SETTINGS.wireWeights?.chaos || clamped?.chaos === DEFAULT_CHAOS,
        'non-numeric weight falls back',
    );
    assert(sanitizeWireWeights('nope') === null, 'non-object weights stay absent');
    assert(
        sanitizeWireSources(['Lemmy.World', 'mast.example', 'lemmy.world', JUNK_SOURCE_ENTRY, '']).join(',') ===
            'lemmy.world,mast.example',
        'wireSources normalizes, dedupes, and drops junk',
    );
    const withWeights = sanitizeSyncedSettings({ instance: 'lemmy.ml', theme: 'dark', wireWeights: { chaos: 10 } });
    assert(withWeights.theme === 'dark', 'synced theme survives sanitization');
    assert(withWeights.wireWeights?.chaos === 10, 'synced wire weights survive sanitization');

    // fetch: null document -> null; document -> sanitized settings; auth+version headers sent
    const seenGet: Seen[] = [];
    const emptyFetch = routedFetch(seenGet, () => ({
        status: HTTP_OK_STATUS,
        body: { settings: null, updatedAt: null },
    }));
    assert(
        (await fetchSyncedSettings({ base: BASE, fetchImpl: emptyFetch }, TOKEN)) === null,
        'empty account document fetches null',
    );
    assert(
        seenGet[0]?.headers.get('Authorization') === `Bearer ${TOKEN}`,
        'settings fetch carries the workbench token',
    );
    assert(seenGet[0]?.headers.get('X-Api-Version') === '1', 'settings fetch carries the API version header');

    const docFetch = routedFetch([], () => ({
        status: HTTP_OK_STATUS,
        body: {
            settings: { instance: 'lemmy.world', viewMode: 'scroll', token: 'x' },
            updatedAt: '2026-01-01T00:00:00Z',
        },
    }));
    const remote = await fetchSyncedSettings({ base: BASE, fetchImpl: docFetch }, TOKEN);
    assert(remote?.instance === 'lemmy.world', 'synced document instance lands');
    assert(remote?.viewMode === 'scroll', 'synced document view mode lands');
    assert(!('token' in (remote ?? {})), 'synced document is sanitized on entry');
    const withSources = sanitizeSyncedSettings({ instance: 'lemmy.ml', wireSources: ['Lemmy.World', 'mast.example'] });
    assert(
        withSources.wireSources?.join(',') === 'lemmy.world,mast.example',
        'synced wireSources survive sanitization',
    );

    // put: body is {settings: payload} only; failure returns false, never throws
    const seenPut: Seen[] = [];
    const putFetch = routedFetch(seenPut, () => ({
        status: HTTP_OK_STATUS,
        body: { settings: payload, updatedAt: null },
    }));
    const putOk = await putSyncedSettings({ base: BASE, fetchImpl: putFetch }, TOKEN, DEFAULT_SETTINGS);
    assert(putOk === true, 'settings put succeeds against a healthy companion');
    const putBody = JSON.parse(seenPut[0]?.body ?? '{}') as Record<string, unknown>;
    assert(Object.keys(putBody).join(',') === 'settings', 'put body wraps only the settings document');
    assert(
        (await putSyncedSettings({ base: BASE, fetchImpl: failingFetch }, TOKEN, DEFAULT_SETTINGS)) === false,
        'put failure returns false instead of throwing',
    );

    // Jev ranking: scores map by candidate id; failures degrade to an empty map
    const seenRank: Seen[] = [];
    const rankFetch = routedFetch(seenRank, () => ({
        status: HTTP_OK_STATUS,
        body: { scores: { a: 0.91, b: 0.12 }, model: 'jev-1.14.0' },
    }));
    const scores = await rankWireCandidates({ base: BASE, fetchImpl: rankFetch }, TOKEN, 'Senate leaders near a deal', [
        { id: 'a', text: 'House counters the deal' },
        { id: 'b', text: 'Weather turns cold' },
    ]);
    const EXPECTED_JEV_HIGH = 0.91;
    const EXPECTED_JEV_LOW = 0.12;
    assert(
        scores.get('a') === EXPECTED_JEV_HIGH && scores.get('b') === EXPECTED_JEV_LOW,
        'jev scores map by candidate id',
    );
    assert(seenRank[0]?.headers.get('Authorization') === 'Bearer ' + TOKEN, 'rank call carries the workbench token');
    assert(
        (await rankWireCandidates({ base: BASE, fetchImpl: failingFetch }, TOKEN, 'hook', [{ id: 'a', text: 'x' }]))
            .size === 0,
        'rank failure returns empty map',
    );

    // Wire signals: token + version headers, normalized payload, failure returns false
    const seenSignals: Seen[] = [];
    const signalsFetch = routedFetch(seenSignals, () => ({
        status: HTTP_OK_STATUS,
        body: { accepted: 1, forwarded: true },
    }));
    const ok = await submitWireSignals({ base: BASE, fetchImpl: signalsFetch }, TOKEN, [
        { kind: 'hashtag', key: 'foodprices', action: 'more' },
    ]);
    assert(ok === true, 'signal submission succeeds');
    assert(seenSignals[0]?.url === `${BASE}/api/v1/wire/signals`, 'signals hit the wire endpoint');
    assert(seenSignals[0]?.headers.get('Authorization') === `Bearer ${TOKEN}`, 'signals carry the bearer token');
    assert(seenSignals[0]?.headers.get('X-Api-Version') === '1', 'signals carry the version header');
    assert(
        (await submitWireSignals({ base: BASE, fetchImpl: failingFetch }, TOKEN, [
            { kind: 'hashtag', key: 'a', action: 'more' },
        ])) === false,
        'signal failure returns false without throwing',
    );
}
