import { getScopedItem, setScopedItem } from '../account-scope';

const RECENTS_KEY = 'times-up:palette-recents';
const MAX_RECENT_COMMANDS = 8;

/** Recently run palette command ids, most recent first. Device-local on purpose. */
export function loadRecentCommandIds(): string[] {
    try {
        const raw = getScopedItem(RECENTS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        const out: string[] = [];
        for (const entry of parsed) {
            if (typeof entry !== 'string' || !entry || out.includes(entry)) continue;
            out.push(entry);
            if (out.length >= MAX_RECENT_COMMANDS) break;
        }
        return out;
    } catch {
        return [];
    }
}

export function recordRecentCommand(id: string): void {
    if (!id) return;
    const next = [id, ...loadRecentCommandIds().filter((existing) => existing !== id)].slice(0, MAX_RECENT_COMMANDS);
    try {
        setScopedItem(RECENTS_KEY, JSON.stringify(next));
    } catch {
        // storage unavailable; recents just won't persist
    }
}
