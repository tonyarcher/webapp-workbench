/**
 * Account-scoped tombstones for per-view settings removed locally. A whole-map
 * push of local view settings cannot by itself delete server rows that are no
 * longer in the map, so these keys are sent as explicit nulls on the next push.
 */
import { getScopedItem, removeScopedItem, setScopedItem } from '../../account-scope';

const DELETED_VIEW_KEYS_KEY = 'times-up:view-settings-deleted';

export function loadDeletedViewKeys(): string[] {
    try {
        const raw = getScopedItem(DELETED_VIEW_KEYS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return [...new Set(parsed.filter((key): key is string => typeof key === 'string' && key.length > 0))];
    } catch {
        return [];
    }
}

export function rememberDeletedViewKeys(keys: Iterable<string>): void {
    const incoming = [...keys].filter((key) => key.length > 0);
    if (!incoming.length) return;
    try {
        const next = new Set(loadDeletedViewKeys());
        for (const key of incoming) next.add(key);
        setScopedItem(DELETED_VIEW_KEYS_KEY, JSON.stringify([...next]));
    } catch {
        // storage unavailable; the next prune will still remove the local row
    }
}

export function forgetDeletedViewKeys(keys: Iterable<string>): void {
    const drop = new Set(keys);
    if (!drop.size) return;
    try {
        const kept = loadDeletedViewKeys().filter((key) => !drop.has(key));
        if (kept.length) setScopedItem(DELETED_VIEW_KEYS_KEY, JSON.stringify(kept));
        else removeScopedItem(DELETED_VIEW_KEYS_KEY);
    } catch {
        // storage unavailable; nothing to clear
    }
}

export function clearDeletedViewKeys(): void {
    try {
        removeScopedItem(DELETED_VIEW_KEYS_KEY);
    } catch {
        // storage unavailable; nothing to clear
    }
}
