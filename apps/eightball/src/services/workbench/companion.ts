// Eightball companion API client (S7 settings-sync slice): capability probe
// plus the per-user settings document endpoints. The companion is a bolt-on:
// absent, mismatched, or down means local-only behavior, never an error
// surface. Payloads are built by picking Settings fields explicitly, so no
// credential-shaped value can ride along; tokens never appear in errors.
import { DEFAULT_SETTINGS, DEFAULT_WIRE_WEIGHTS } from '../../types';
import type { Settings, ThemeSetting, WireWeights } from '../../types';

const API_VERSION = '1';
const CAPABILITIES_PATH = '/capabilities';
const SETTINGS_PATH = '/api/v1/settings';
const DEFAULT_TIMEOUT_MS = 10_000;

export const SETTINGS_SYNC_FEATURE = 'settings-sync';

export interface CompanionProbe {
    available: boolean;
    features: string[];
    version: string | null;
}

export interface CompanionDeps {
    base: string;
    fetchImpl?: typeof fetch;
}

const SETTINGS_KEYS = [
    'instance',
    'feedType',
    'communityType',
    'postSort',
    'communitySort',
    'nsfwFilter',
    'viewMode',
] as const;

type SettingsKey = (typeof SETTINGS_KEYS)[number];

const MAX_WIRE_SOURCES = 8;
const MAX_HOST_LENGTH = 255;

/** Keeps only valid, unique host strings within the source cap. */
export function sanitizeWireSources(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const out: string[] = [];
    for (const entry of value) {
        if (typeof entry !== 'string') continue;
        const host = entry.trim().toLowerCase();
        if (!host || host.length > MAX_HOST_LENGTH || out.includes(host)) continue;
        out.push(host);
        if (out.length >= MAX_WIRE_SOURCES) break;
    }
    return out;
}

const WEIGHT_KEYS: (keyof WireWeights)[] = ['timesUp', 'hotness', 'recency', 'storyFlow', 'chaos', 'handSize'];
const WEIGHT_MIN = 0;
const WEIGHT_MAX = 100;
const HAND_SIZE_MIN = 5;
const HAND_SIZE_MAX = 9;

function clampWeight(value: unknown, fallback: number, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Parses a synced wireWeights document field-by-field with clamping.
 * Returns null when the value is not an object at all (field stays absent).
 */
export function sanitizeWireWeights(value: unknown): WireWeights | null {
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Record<string, unknown>;
    const weights: WireWeights = { ...DEFAULT_WIRE_WEIGHTS };
    for (const key of WEIGHT_KEYS) {
        const min = key === 'handSize' ? HAND_SIZE_MIN : WEIGHT_MIN;
        const max = key === 'handSize' ? HAND_SIZE_MAX : WEIGHT_MAX;
        weights[key] = clampWeight(record[key], DEFAULT_WIRE_WEIGHTS[key], min, max);
    }
    return weights;
}

/** Resolves possibly-absent weights to a complete, clamped set. */
export function resolveWireWeights(value: WireWeights | undefined | null): WireWeights {
    return sanitizeWireWeights(value) ?? { ...DEFAULT_WIRE_WEIGHTS };
}

/** The exact document the client ever sends: Settings fields only. */
export function settingsPayload(settings: Settings): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    for (const key of SETTINGS_KEYS) payload[key] = String(settings[key]);
    if (settings.theme) payload['theme'] = settings.theme;
    if (settings.wireWeights) payload['wireWeights'] = resolveWireWeights(settings.wireWeights);
    if (settings.wireSources) payload['wireSources'] = sanitizeWireSources(settings.wireSources);
    return payload;
}

/**
 * Validates an untrusted synced document down to known Settings fields.
 * Unknown keys are dropped; non-string values fall back to defaults.
 */
export function sanitizeSyncedSettings(value: unknown): Settings {
    const merged: Settings = { ...DEFAULT_SETTINGS };
    if (typeof value !== 'object' || value === null) return merged;
    const record = value as Record<string, unknown>;
    for (const key of SETTINGS_KEYS) {
        const field: SettingsKey = key;
        const raw = record[field];
        if (typeof raw === 'string' && raw) {
            merged[field] = raw as never;
        }
    }
    const weights = sanitizeWireWeights(record['wireWeights']);
    if (weights) merged.wireWeights = weights;
    const theme = record['theme'];
    if (theme === 'dark' || theme === 'light' || theme === 'oled' || theme === 'system') {
        const themeSetting: ThemeSetting = theme;
        merged.theme = themeSetting;
    }
    const sources = record['wireSources'];
    if (Array.isArray(sources)) merged.wireSources = sanitizeWireSources(sources);
    return merged;
}

async function fetchJson(deps: CompanionDeps, path: string, init?: RequestInit): Promise<unknown> {
    const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
    const response = await fetchImpl(`${deps.base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`companion ${path} answered ${response.status}`);
    return (await response.json()) as unknown;
}

/** Probes the companion like B1 probes instances. Never throws. */
export async function probeCompanion(deps: CompanionDeps): Promise<CompanionProbe> {
    try {
        const data = await fetchJson(deps, CAPABILITIES_PATH);
        const record = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
        const features = Array.isArray(record['features'])
            ? record['features'].filter((entry): entry is string => typeof entry === 'string')
            : [];
        const version = typeof record['version'] === 'string' ? record['version'] : null;
        const probe: CompanionProbe = { available: true, features, version };
        return probe;
    } catch {
        const probe: CompanionProbe = { available: false, features: [], version: null };
        return probe;
    }
}

export function hasSettingsSync(probe: CompanionProbe): boolean {
    return probe.available && probe.features.includes(SETTINGS_SYNC_FEATURE);
}

function authHeaders(token: string): Record<string, string> {
    return {
        Authorization: `Bearer ${token}`,
        'X-Api-Version': API_VERSION,
        'Content-Type': 'application/json',
    };
}

/** GET the synced settings document; null when the account has none yet. */
export async function fetchSyncedSettings(deps: CompanionDeps, token: string): Promise<Settings | null> {
    const data = await fetchJson(deps, SETTINGS_PATH, { headers: authHeaders(token) });
    const record = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
    const remote = record['settings'];
    if (remote === null || remote === undefined) return null;
    return sanitizeSyncedSettings(remote);
}

export interface WireRankCandidate {
    id: string;
    text: string;
}

/**
 * Asks the companion to rank candidates by Jev continuation probability
 * (S7/P2 slot, server-side only — the key never reaches the browser).
 * Returns an empty map on any failure; callers keep deterministic dealing.
 */
export async function rankWireCandidates(
    deps: CompanionDeps,
    token: string,
    hookText: string,
    candidates: WireRankCandidate[],
): Promise<Map<string, number>> {
    try {
        const data = await fetchJson(deps, '/api/v1/wire/rank', {
            method: 'POST',
            headers: authHeaders(token),
            body: JSON.stringify({ hookText, candidates }),
        });
        const record = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
        const rawScores = record['scores'];
        const scores = new Map<string, number>();
        if (typeof rawScores === 'object' && rawScores !== null) {
            for (const [id, value] of Object.entries(rawScores)) {
                if (typeof value === 'number' && Number.isFinite(value)) scores.set(id, value);
            }
        }
        return scores;
    } catch {
        return new Map<string, number>();
    }
}

/** PUT the local settings document. Returns false (never throws) on failure. */
export async function putSyncedSettings(deps: CompanionDeps, token: string, settings: Settings): Promise<boolean> {
    try {
        await fetchJson(deps, SETTINGS_PATH, {
            method: 'PUT',
            headers: authHeaders(token),
            body: JSON.stringify({ settings: settingsPayload(settings) }),
        });
        return true;
    } catch {
        return false;
    }
}

export const WIRE_SIGNALS_FEATURE = 'wire-signals';
const WIRE_SIGNALS_PATH = '/api/v1/wire/signals';

export interface WireSignal {
    kind: 'hashtag' | 'domain' | 'instance' | 'group' | 'author' | 'keyword';
    key: string;
    action: 'more' | 'less' | 'mute' | 'open' | 'dismiss';
}

export function hasWireSignals(probe: CompanionProbe): boolean {
    return probe.available && probe.features.includes(WIRE_SIGNALS_FEATURE);
}

/** Best-effort signal submission; never throws, never breaks reading. */
export async function submitWireSignals(deps: CompanionDeps, token: string, signals: WireSignal[]): Promise<boolean> {
    if (signals.length === 0) return false;
    try {
        const data = await fetchJson(deps, WIRE_SIGNALS_PATH, {
            method: 'POST',
            headers: authHeaders(token),
            body: JSON.stringify({ signals }),
        });
        const record = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
        return record['accepted'] !== undefined;
    } catch {
        return false;
    }
}
