/**
 * Saved research sessions (L4): named local snapshots of where an
 * investigation was left — route, open case/article, and list scroll.
 * App-first storage: account-scoped localStorage, no API sync yet.
 * Cross-device session sync is deferred follow-up work (see #111).
 */
import { getScopedItem, setScopedItem } from '../account-scope';

const RECENT_SESSION_DAYS = 7;
const LARGE_COUNT_THRESHOLD = 10_000;

export interface ResearchSession {
    id: string;
    name: string;
    /** Hash route without '#/', e.g. 'board/<id>' or 'search?q=x&article=y'. */
    route: string;
    viewKind: string;
    /** API scope for new-row counts: 'all' | 'feed:<id>' | 'folder:<id>'. */
    scope: string;
    boardId: string | null;
    articleId: string | null;
    scrollTop: number;
    savedAt: number;
    lastTouchedAt: number;
}

export const SESSIONS_KEY = 'times-up:research-sessions';
const MAX_SESSIONS = 50;

function isSession(value: unknown): value is ResearchSession {
    if (typeof value !== 'object' || value === null) return false;
    const s = value as Record<string, unknown>;
    return (
        typeof s['id'] === 'string' &&
        typeof s['name'] === 'string' &&
        typeof s['route'] === 'string' &&
        typeof s['viewKind'] === 'string' &&
        typeof s['scope'] === 'string' &&
        (typeof s['boardId'] === 'string' || s['boardId'] === null) &&
        (typeof s['articleId'] === 'string' || s['articleId'] === null) &&
        typeof s['scrollTop'] === 'number' &&
        Number.isFinite(s['scrollTop']) &&
        typeof s['savedAt'] === 'number' &&
        Number.isFinite(s['savedAt']) &&
        typeof s['lastTouchedAt'] === 'number' &&
        Number.isFinite(s['lastTouchedAt'])
    );
}

function byTouchedDesc(a: ResearchSession, b: ResearchSession): number {
    return b.lastTouchedAt - a.lastTouchedAt;
}

export function loadSessions(): ResearchSession[] {
    try {
        const raw = getScopedItem(SESSIONS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(isSession).sort(byTouchedDesc).slice(0, MAX_SESSIONS);
    } catch {
        return [];
    }
}

function persist(sessions: ResearchSession[]): ResearchSession[] {
    const ordered = [...sessions].sort(byTouchedDesc).slice(0, MAX_SESSIONS);
    try {
        setScopedItem(SESSIONS_KEY, JSON.stringify(ordered));
    } catch {
        // storage unavailable; the in-memory list is lost on reload
    }
    return ordered;
}

export function saveSession(session: ResearchSession): ResearchSession[] {
    const rest = loadSessions().filter((s) => s.id !== session.id);
    return persist([session, ...rest]);
}

export function deleteSession(id: string): ResearchSession[] {
    return persist(loadSessions().filter((s) => s.id !== id));
}

export function touchSession(id: string, now = Date.now()): ResearchSession[] {
    const list = loadSessions().map((s) => (s.id === id ? { ...s, lastTouchedAt: now } : s));
    return persist(list);
}

function sinceLabel(savedAt: number, now: number): string {
    const dayMs = 86_400_000;
    if (now - savedAt < RECENT_SESSION_DAYS * dayMs) {
        return new Date(savedAt).toLocaleDateString('en-US', { weekday: 'long' });
    }
    return new Date(savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Gentle staleness note: how much arrived since the session was saved. */
export function stalenessLabel(savedAt: number, count: number | null, now = Date.now()): string {
    if (count === null) return 'New rows unknown';
    const day = sinceLabel(savedAt, now);
    if (count === 0) return `No new rows since ${day}`;
    if (count === 1) return `1 new row since ${day}`;
    const shown = count >= LARGE_COUNT_THRESHOLD ? '10,000+' : String(count);
    return `${shown} new rows since ${day}`;
}
