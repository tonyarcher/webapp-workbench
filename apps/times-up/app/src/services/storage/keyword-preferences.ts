import { getScopedItem, setScopedItem } from '../account-scope';

export type KeywordVolume = 'more' | 'less' | 'mute';
export type KeywordSpin = 'positive' | 'balanced' | 'negative' | 'any';

export interface KeywordPreference {
    key: string;
    volume: KeywordVolume;
    spin: KeywordSpin;
    updatedAt: number;
}

// Account-scoped like every other per-account store: getScopedItem adopts a
// legacy per-browser value once for the first account that reads it, then
// removes the unscoped key so it cannot leak into the next account (#217).
const STORAGE_KEY = 'times-up:keyword-preferences:v1';
const MAX_ITEMS = 300;

function clean(value: unknown): KeywordPreference | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    const key = typeof raw['key'] === 'string' ? raw['key'].trim().toLowerCase() : '';
    if (!key) return null;
    const volumeRaw = raw['volume'];
    const volume: KeywordVolume =
        volumeRaw === 'more' || volumeRaw === 'less' || volumeRaw === 'mute' ? volumeRaw : 'more';
    const spinRaw = raw['spin'];
    const spin: KeywordSpin =
        spinRaw === 'positive' || spinRaw === 'balanced' || spinRaw === 'negative' || spinRaw === 'any'
            ? spinRaw
            : 'any';
    const updated = raw['updatedAt'];
    const updatedAt = typeof updated === 'number' && Number.isFinite(updated) ? updated : 0;
    return { key, volume, spin, updatedAt };
}

export function loadKeywordPreferences(): KeywordPreference[] {
    try {
        const raw = getScopedItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map(clean)
            .filter((item): item is KeywordPreference => item !== null)
            .slice(0, MAX_ITEMS);
    } catch {
        return [];
    }
}

function save(items: KeywordPreference[]): void {
    try {
        setScopedItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
    } catch {
        // storage unavailable; keep in-memory behavior best-effort
    }
}

export function setKeywordPreference(
    key: string,
    patch: Partial<Pick<KeywordPreference, 'volume' | 'spin'>>,
): KeywordPreference[] {
    const normalized = key.trim().toLowerCase();
    if (!normalized) return loadKeywordPreferences();
    const items = loadKeywordPreferences();
    const existing = items.find((item) => item.key === normalized);
    const next: KeywordPreference = {
        key: normalized,
        volume: patch.volume ?? existing?.volume ?? 'more',
        spin: patch.spin ?? existing?.spin ?? 'any',
        updatedAt: Date.now(),
    };
    const rest = items.filter((item) => item.key !== normalized);
    const merged = [next, ...rest].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_ITEMS);
    save(merged);
    return merged;
}
