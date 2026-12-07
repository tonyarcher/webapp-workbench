import type { Feed, Folder, SavedSearch } from '../../packages/core/types';
import type { InterestImportReport } from '../api/system/api-interests';
import { loadMuteRules, type MuteRule } from '../filters/mute-rules';
import { parseInterestReport } from '../interests/interest-report';

const LEGACY_FIELD_COUNT = 4;
const LEGACY_SITE_URL_FIELD = 2;
const SITE_URL_FIELD = 3;
const LEGACY_FOLDERS_FIELD = 3;
const FOLDERS_FIELD = 4;

/** D3 portable export: a JSON archive and a line-separated text mirror. */
export const ARCHIVE_VERSION = 1;
const CELL_ESCAPE = /\\([\\tnr|,])/g;

export interface ArchiveStarredArticle {
    articleId: string;
    feedId?: string | undefined;
    feedTitle?: string | undefined;
    title: string;
    link?: string | undefined;
    author?: string | undefined;
    summary?: string | undefined;
    publishedAt?: number | undefined;
}

export interface ArchiveBoard {
    id?: string | undefined;
    title: string;
    createdAt?: number | undefined;
    sortOrder?: number | undefined;
    entries: Array<{
        articleId: string;
        feedId?: string | undefined;
        feedTitle?: string | undefined;
        title: string;
        link?: string | undefined;
        author?: string | undefined;
        summary?: string | undefined;
        publishedAt?: number | undefined;
        note: string;
        addedAt: number;
        sortOrder?: number | undefined;
    }>;
}

export interface LibraryArchive {
    version: number;
    exportedAt: string;
    folders: Array<{ id?: string | undefined; title: string; createdAt: number }>;
    feeds: Array<{
        id?: string | undefined;
        title: string;
        url: string;
        siteUrl?: string | undefined;
        folders: string[];
    }>;
    savedSearches: Array<{
        title: string;
        query: string;
        scopeKind: string;
        scopeId?: string | undefined;
        alert: boolean;
    }>;
    muteRules: MuteRule[];
    starredArticles?: ArchiveStarredArticle[] | undefined;
    boards?: ArchiveBoard[] | undefined;
    settings?: Record<string, unknown> | undefined;
    interestReport?: InterestImportReport | undefined;
}

/** Build a versioned archive from the library the app already holds. */
export function buildArchive(
    folders: Folder[],
    feeds: Feed[],
    savedSearches: SavedSearch[],
    muteRules: MuteRule[] = loadMuteRules(),
    now: Date = new Date(),
    interestReport?: InterestImportReport,
    extras?: {
        starredArticles?: ArchiveStarredArticle[];
        boards?: ArchiveBoard[];
        settings?: Record<string, unknown>;
    },
): LibraryArchive {
    const titleById = new Map(folders.map((f) => [f.id, f.title]));
    return {
        version: ARCHIVE_VERSION,
        exportedAt: now.toISOString(),
        folders: folders.map((f) => ({ id: f.id, title: f.title, createdAt: f.createdAt })),
        feeds: feeds.map((f) => ({
            id: f.id,
            title: f.title,
            url: f.url,
            ...(f.siteUrl ? { siteUrl: f.siteUrl } : {}),
            folders: f.folderIds.map((id) => titleById.get(id)).filter((t): t is string => t !== undefined),
        })),
        savedSearches: savedSearches.map((s) => ({
            title: s.title,
            query: s.query,
            scopeKind: s.scopeKind,
            ...(s.scopeId ? { scopeId: s.scopeId } : {}),
            alert: s.alert === true,
        })),
        muteRules,
        ...(extras?.starredArticles?.length ? { starredArticles: extras.starredArticles } : {}),
        ...(extras?.boards?.length ? { boards: extras.boards } : {}),
        ...(extras?.settings && Object.keys(extras.settings).length ? { settings: extras.settings } : {}),
        ...(interestReport ? { interestReport } : {}),
    };
}

/**
 * Line-separated mirror of the same archive. One record per line, tab
 * separated; fields within a record are escaped. Easy to diff, grep, and edit
 * in a text editor, the way a TikTok text export reads.
 */
export function archiveToText(archive: LibraryArchive): string {
    const lines = [`version\t${archive.version}`, `exportedAt\t${archive.exportedAt}`];
    for (const f of archive.folders) lines.push(`folder\t${cell(f.id ?? '')}\t${cell(f.title)}\t${f.createdAt}`);
    for (const f of archive.feeds) {
        lines.push(
            `feed\t${cell(f.id ?? '')}\t${cell(f.title)}\t${cell(f.url)}\t${cell(f.siteUrl ?? '')}\t${f.folders.map(cell).join('|')}`,
        );
    }
    for (const s of archive.savedSearches) {
        lines.push(
            `search\t${cell(s.title)}\t${cell(s.query)}\t${s.scopeKind}\t${cell(s.scopeId ?? '')}\t${s.alert ? 1 : 0}`,
        );
    }
    for (const r of archive.muteRules) lines.push(`mute\t${cell(r.id)}\t${cell(JSON.stringify(r))}`);
    for (const a of archive.starredArticles ?? []) lines.push(`starred\t${cell(JSON.stringify(a))}`);
    for (const b of archive.boards ?? []) {
        lines.push(`board\t${cell(b.id ?? '')}\t${cell(b.title)}\t${b.createdAt ?? 0}\t${b.sortOrder ?? 0}`);
        for (const e of b.entries) lines.push(`boardEntry\t${cell(b.id ?? b.title)}\t${cell(JSON.stringify(e))}`);
    }
    if (archive.settings) lines.push(`settings\t${cell(JSON.stringify(archive.settings))}`);
    if (archive.interestReport) lines.push(`interestReport\t${cell(JSON.stringify(archive.interestReport))}`);
    return `${lines.join('\n')}\n`;
}

function cell(value: string): string {
    return value
        .replace(/\\/g, '\\\\')
        .replace(/\t/g, '\\t')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\|/g, '\\|')
        .replace(/,/g, '\\,');
}

/** Read the text mirror back. Unknown lines and future versions are ignored. */
export function textToArchive(text: string): LibraryArchive | null {
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    const get = (key: string): string[] | null => {
        const line = lines.find((l) => l.startsWith(`${key}\t`));
        return line ? line.slice(key.length + 1).split('\t') : null;
    };
    const version = Number(get('version')?.[0] ?? 0);
    if (version !== ARCHIVE_VERSION) return null;
    const folders: LibraryArchive['folders'] = [];
    const feeds: LibraryArchive['feeds'] = [];
    const savedSearches: LibraryArchive['savedSearches'] = [];
    const muteRules: MuteRule[] = [];
    const starredArticles: ArchiveStarredArticle[] = [];
    const boards: ArchiveBoard[] = [];
    const boardByKey = new Map<string, ArchiveBoard>();
    let settings: Record<string, unknown> | undefined;
    let interestReport: InterestImportReport | undefined;
    for (const line of lines) {
        const [kind, ...fields] = line.split('\t');
        if (kind === 'folder') {
            const legacy = fields.length === 2;
            folders.push({
                id: legacy ? undefined : uncell(fields[0] ?? '') || undefined,
                title: uncell(fields[legacy ? 0 : 1] ?? ''),
                createdAt: Number(fields[legacy ? 1 : 2] ?? 0),
            });
        }
        if (kind === 'feed') {
            const legacy = fields.length === LEGACY_FIELD_COUNT;
            feeds.push({
                id: legacy ? undefined : uncell(fields[0] ?? '') || undefined,
                title: uncell(fields[legacy ? 0 : 1] ?? ''),
                url: uncell(fields[legacy ? 1 : 2] ?? ''),
                siteUrl: uncell(fields[legacy ? LEGACY_SITE_URL_FIELD : SITE_URL_FIELD] ?? '') || undefined,
                folders: (fields[legacy ? LEGACY_FOLDERS_FIELD : FOLDERS_FIELD] ?? '')
                    .split('|')
                    .filter(Boolean)
                    .map(uncell),
            });
        }
        if (kind === 'search') {
            savedSearches.push({
                title: uncell(fields[0] ?? ''),
                query: uncell(fields[1] ?? ''),
                scopeKind: fields[2] ?? 'all',
                scopeId: uncell(fields[3] ?? '') || undefined,
                alert: fields[4] === '1',
            });
        }
        if (kind === 'mute') {
            try {
                const rule = JSON.parse(uncell(fields[1] ?? '')) as MuteRule;
                if (rule && typeof rule.id === 'string') muteRules.push(rule);
            } catch {
                // A damaged line is skipped; the rest of the archive still loads.
            }
        }
        if (kind === 'starred') {
            try {
                const a = JSON.parse(uncell(fields[0] ?? '')) as ArchiveStarredArticle;
                if (a && typeof a.articleId === 'string' && typeof a.title === 'string') starredArticles.push(a);
            } catch {
                /* skip damaged line */
            }
        }
        if (kind === 'board') {
            const b: ArchiveBoard = {
                id: uncell(fields[0] ?? '') || undefined,
                title: uncell(fields[1] ?? ''),
                createdAt: Number(fields[2] ?? 0) || undefined,
                sortOrder: Number(fields[3] ?? 0) || undefined,
                entries: [],
            };
            boards.push(b);
            boardByKey.set(b.id ?? b.title, b);
        }
        if (kind === 'boardEntry') {
            try {
                const key = uncell(fields[0] ?? '');
                const e = JSON.parse(uncell(fields[1] ?? '')) as ArchiveBoard['entries'][number];
                const board = boardByKey.get(key);
                if (board && e && typeof e.articleId === 'string') board.entries.push(e);
            } catch {
                /* skip damaged line */
            }
        }
        if (kind === 'settings') {
            try {
                const v = JSON.parse(uncell(fields[0] ?? ''));
                if (v && typeof v === 'object' && !Array.isArray(v)) settings = v as Record<string, unknown>;
            } catch {
                /* skip damaged line */
            }
        }
        if (kind === 'interestReport') {
            const report = parseInterestReport(uncell(fields[0] ?? ''));
            if (!report) return null;
            interestReport = report;
        }
    }
    return {
        version,
        exportedAt: get('exportedAt')?.[0] ?? new Date().toISOString(),
        folders,
        feeds,
        savedSearches,
        muteRules,
        ...(starredArticles.length ? { starredArticles } : {}),
        ...(boards.length ? { boards } : {}),
        ...(settings ? { settings } : {}),
        ...(interestReport ? { interestReport } : {}),
    };
}

export function parseArchive(text: string): LibraryArchive | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (!trimmed.startsWith('{')) return textToArchive(trimmed);
    try {
        const parsed = JSON.parse(trimmed) as Partial<LibraryArchive> | null;
        if (
            !parsed ||
            parsed.version !== ARCHIVE_VERSION ||
            !Array.isArray(parsed.folders) ||
            !Array.isArray(parsed.feeds) ||
            !Array.isArray(parsed.savedSearches) ||
            !Array.isArray(parsed.muteRules)
        )
            return null;
        if (parsed.interestReport !== undefined) {
            const report = parseInterestReport(JSON.stringify(parsed.interestReport));
            if (!report) return null;
            return { ...parsed, interestReport: report } as LibraryArchive;
        }
        return parsed as LibraryArchive;
    } catch {
        return null;
    }
}

function uncell(value: string): string {
    return value.replace(CELL_ESCAPE, (_match: string, escape: string) => {
        switch (escape) {
            case '\\':
                return '\\';
            case 't':
                return '\t';
            case 'n':
                return '\n';
            case 'r':
                return '\r';
            case '|':
                return '|';
            default:
                return ',';
        }
    });
}
