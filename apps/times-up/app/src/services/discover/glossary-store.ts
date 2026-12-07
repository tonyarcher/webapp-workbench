/**
 * Saved glossary entries (M4): cited explanations the reader keeps,
 * grouped by the folder of the source article's feed. Account-scoped
 * local storage, following the sessions.ts precedent.
 */
import { getScopedItem, setScopedItem } from '../account-scope';

export interface GlossaryEntry {
    id: string;
    term: string;
    text: string;
    articleId: string;
    folderId: string | null;
    folderTitle: string | null;
    savedAt: number;
}

export const GLOSSARY_KEY = 'times-up:glossary-entries';

function isEntry(value: unknown): value is GlossaryEntry {
    if (typeof value !== 'object' || value === null) return false;
    const e = value as Record<string, unknown>;
    return (
        typeof e['id'] === 'string' &&
        typeof e['term'] === 'string' &&
        typeof e['text'] === 'string' &&
        typeof e['articleId'] === 'string' &&
        (typeof e['folderId'] === 'string' || e['folderId'] === null) &&
        (typeof e['folderTitle'] === 'string' || e['folderTitle'] === null) &&
        typeof e['savedAt'] === 'number'
    );
}

export function loadGlossaryEntries(): GlossaryEntry[] {
    try {
        const raw = getScopedItem(GLOSSARY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(isEntry).sort((a, b) => b.savedAt - a.savedAt);
    } catch {
        return [];
    }
}

export function saveGlossaryEntry(entry: Omit<GlossaryEntry, 'id' | 'savedAt'>): GlossaryEntry[] {
    const saved: GlossaryEntry = { ...entry, id: crypto.randomUUID(), savedAt: Date.now() };
    const rest = loadGlossaryEntries().filter((e) => !(e.term === saved.term && e.articleId === saved.articleId));
    const next = [saved, ...rest];
    try {
        setScopedItem(GLOSSARY_KEY, JSON.stringify(next));
    } catch {
        // storage unavailable; entry is lost on reload
    }
    return next;
}

export function deleteGlossaryEntry(id: string): GlossaryEntry[] {
    const next = loadGlossaryEntries().filter((e) => e.id !== id);
    try {
        setScopedItem(GLOSSARY_KEY, JSON.stringify(next));
    } catch {
        // storage unavailable
    }
    return next;
}

export interface GlossaryGroup {
    folderTitle: string | null;
    entries: GlossaryEntry[];
}

/** Entries grouped by folder title (Ungrouped last), newest first inside. */
export function groupGlossaryByFolder(entries: GlossaryEntry[]): GlossaryGroup[] {
    const groups = new Map<string | null, GlossaryEntry[]>();
    for (const entry of entries) {
        const list = groups.get(entry.folderTitle) ?? [];
        list.push(entry);
        groups.set(entry.folderTitle, list);
    }
    return [...groups.entries()]
        .sort((a, b) => {
            if (a[0] === null) return 1;
            if (b[0] === null) return -1;
            return a[0].localeCompare(b[0]);
        })
        .map(([folderTitle, groupEntries]) => ({ folderTitle, entries: groupEntries }));
}
