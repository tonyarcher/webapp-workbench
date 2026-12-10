// D3 archive import. Rebuild folders, feeds, saved searches, and mute rules
// from the portable JSON/text archive. API calls are injected so the mapping
// and failure handling stay testable under the Node smoke harness.

import type {
    InterestImportConflict,
    InterestImportReport,
    InterestReportImportResult,
} from '../api/system/api-interests';
import { parseInterestReport } from '../interests/interest-report';
import type { MuteRule } from '../filters/mute-rules';
import type { ArchiveBoard, ArchiveStarredArticle, LibraryArchive } from './portable-export';

/** One skipped item with the reason it did not import. */
export interface ImportSkipDetail {
    kind: string;
    name: string;
    reason: string;
}

export interface ArchiveImportResult {
    folders: number;
    feeds: number;
    searches: number;
    rules: number;
    starred: number;
    boards: number;
    boardEntries: number;
    settings: number;
    interests: number;
    interestConflicts: InterestImportConflict[];
    skipped: number;
    /** Per-item skip reasons (bounded); skipped count stays exact. */
    details: ImportSkipDetail[];
}

export function isArchiveFile(name: string): boolean {
    const lower = name.toLowerCase();
    return lower.endsWith('.json') || lower.endsWith('.txt');
}

export interface ArchiveImportDeps {
    addFolder(title: string): Promise<{ id: string }>;
    addFeed(url: string): Promise<{ id: string }>;
    setFeedFolders(feedId: string, folderIds: string[]): Promise<void>;
    createSavedSearch(title: string, query: string, scopeKind: string, scopeId?: string): Promise<{ id: string }>;
    setSavedSearchAlert(id: string, alert: boolean): Promise<void>;
    saveMuteRules(rules: MuteRule[]): void;
    importInterestReport(report: InterestImportReport): Promise<InterestReportImportResult>;
    starArticles?(articleIds: string[]): Promise<void>;
    createBoard?(title: string): Promise<{ id: string }>;
    addToBoard?(boardId: string, articleId: string): Promise<void>;
    setBoardNote?(boardId: string, articleId: string, note: string): Promise<void>;
    applySettings?(settings: Record<string, unknown>): void | Promise<void>;
}

const MAX_SKIP_DETAILS = 200;

function recordSkip(result: ArchiveImportResult, kind: string, name: string, reason: string): void {
    result.skipped += 1;
    if (result.details.length < MAX_SKIP_DETAILS) result.details.push({ kind, name, reason });
}

function errReason(err: unknown): string {
    return err instanceof Error && err.message ? err.message : 'failed';
}

interface IdMaps {
    foldersByOldId: Map<string, string>;
    foldersByTitle: Map<string, string>;
    feedsByOldId: Map<string, string>;
}

async function importFolders(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    const maps: IdMaps = { foldersByOldId: new Map(), foldersByTitle: new Map(), feedsByOldId: new Map() };
    for (const folder of archive.folders) {
        try {
            const created = await deps.addFolder(folder.title);
            if (folder.id) maps.foldersByOldId.set(folder.id, created.id);
            maps.foldersByTitle.set(folder.title, created.id);
            result.folders += 1;
        } catch (err) {
            recordSkip(result, 'folder', folder.title, errReason(err));
        }
    }
    return maps;
}

async function importFeeds(
    archive: LibraryArchive,
    maps: IdMaps,
    deps: ArchiveImportDeps,
    result: ArchiveImportResult,
) {
    for (const feed of archive.feeds) {
        try {
            const created = await deps.addFeed(feed.url);
            if (feed.id) maps.feedsByOldId.set(feed.id, created.id);
            const folderIds = feed.folders
                .map((title) => maps.foldersByTitle.get(title))
                .filter((id): id is string => !!id);
            if (folderIds.length) await deps.setFeedFolders(created.id, folderIds);
            result.feeds += 1;
        } catch (err) {
            recordSkip(result, 'feed', feed.url, errReason(err));
        }
    }
}

function searchName(search: Record<string, unknown> | null): string {
    const title = search?.['title'];
    return typeof title === 'string' && title ? title : '(saved search)';
}

function scopeIdFor(scopeKind: string, scopeId: string | undefined, maps: IdMaps): string | undefined {
    if (!scopeId) return undefined;
    if (scopeKind === 'folder') return maps.foldersByOldId.get(scopeId);
    if (scopeKind === 'feed') return maps.feedsByOldId.get(scopeId);
    return undefined;
}

async function importSearches(
    archive: LibraryArchive,
    maps: IdMaps,
    deps: ArchiveImportDeps,
    result: ArchiveImportResult,
) {
    for (const candidate of archive.savedSearches as unknown[]) {
        try {
            if (!candidate || typeof candidate !== 'object') {
                recordSkip(result, 'saved search', '(saved search)', 'invalid saved search entry');
                continue;
            }
            const search = candidate as Record<string, unknown>;
            if (
                typeof search['title'] !== 'string' ||
                typeof search['query'] !== 'string' ||
                typeof search['scopeKind'] !== 'string' ||
                (search['scopeId'] != null && typeof search['scopeId'] !== 'string')
            ) {
                recordSkip(result, 'saved search', searchName(search), 'missing title, query, or scope');
                continue;
            }
            const scopeId = scopeIdFor(search['scopeKind'], search['scopeId'] as string | undefined, maps);
            if (search['scopeId'] && !scopeId) {
                recordSkip(result, 'saved search', searchName(search), 'scope was not imported');
                continue;
            }
            const created = await deps.createSavedSearch(
                search['title'],
                search['query'],
                search['scopeKind'],
                scopeId,
            );
            if (search['alert'] === true) await deps.setSavedSearchAlert(created.id, true);
            result.searches += 1;
        } catch (err) {
            recordSkip(result, 'saved search', searchName(candidate as Record<string, unknown>), errReason(err));
        }
    }
}

function validMuteRule(value: unknown): value is MuteRule {
    if (!value || typeof value !== 'object') return false;
    const rule = value as Record<string, unknown>;
    const scope = rule['scope'] as Record<string, unknown> | null;
    const match = rule['match'];
    const mode = rule['mode'];
    return (
        typeof rule['id'] === 'string' &&
        Array.isArray(rule['terms']) &&
        rule['terms'].every((term) => typeof term === 'string') &&
        (match === 'title' || match === 'body' || match === 'either' || match === 'author' || match === 'domain') &&
        (mode === undefined || mode === 'plain' || mode === 'pattern') &&
        typeof rule['enabled'] === 'boolean' &&
        !!scope &&
        (scope['kind'] === 'all' ||
            (scope['kind'] === 'folders' &&
                Array.isArray(scope['folderIds']) &&
                scope['folderIds'].every((id) => typeof id === 'string')))
    );
}

function muteRuleName(candidate: unknown): string {
    if (candidate && typeof candidate === 'object') {
        const id = (candidate as Record<string, unknown>)['id'];
        if (typeof id === 'string' && id) return id;
    }
    return '(mute rule)';
}

function importMuteRules(archive: LibraryArchive, maps: IdMaps, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    const rules: MuteRule[] = [];
    for (const candidate of archive.muteRules as unknown[]) {
        try {
            if (!validMuteRule(candidate)) {
                recordSkip(result, 'mute rule', muteRuleName(candidate), 'invalid mute rule');
                continue;
            }
            const mode = candidate.mode === 'pattern' ? 'pattern' : 'plain';
            if (candidate.scope.kind === 'folders') {
                const folderIds = candidate.scope.folderIds
                    .map((id) => maps.foldersByOldId.get(id))
                    .filter((id): id is string => !!id);
                if (folderIds.length !== candidate.scope.folderIds.length) {
                    recordSkip(result, 'mute rule', candidate.id, 'folder scope was not fully imported');
                    continue;
                }
                rules.push({ ...candidate, mode, scope: { kind: 'folders', folderIds } });
            } else {
                rules.push({ ...candidate, mode });
            }
        } catch (err) {
            recordSkip(result, 'mute rule', muteRuleName(candidate), errReason(err));
        }
    }
    deps.saveMuteRules(rules);
    result.rules = rules.length;
}

async function importReport(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    if (!archive.interestReport) return;
    try {
        const report = parseInterestReport(JSON.stringify(archive.interestReport));
        if (!report) {
            recordSkip(result, 'interest report', '(interest report)', 'invalid interest report');
            return;
        }
        const imported = await deps.importInterestReport(report);
        result.interests = imported.imported;
        result.interestConflicts = imported.conflicts;
    } catch (err) {
        recordSkip(result, 'interest report', '(interest report)', errReason(err));
    }
}

async function importStarred(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    const items = (archive.starredArticles ?? []) as unknown[];
    if (items.length === 0) return;
    if (!deps.starArticles) {
        for (const item of items) {
            const a = item as ArchiveStarredArticle;
            const name = a && typeof a.articleId === 'string' && a.articleId ? a.articleId : '(starred article)';
            recordSkip(result, 'starred article', name, 'star import unavailable');
        }
        return;
    }
    const ids: string[] = [];
    for (const item of items) {
        const a = item as ArchiveStarredArticle;
        if (a && typeof a.articleId === 'string' && a.articleId) ids.push(a.articleId);
        else recordSkip(result, 'starred article', '(starred article)', 'missing article id');
    }
    if (ids.length) {
        try {
            await deps.starArticles(ids);
            result.starred = ids.length;
        } catch (err) {
            for (const id of ids) recordSkip(result, 'starred article', id, errReason(err));
        }
    }
}

async function importBoards(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    const boards = (archive.boards ?? []) as unknown[];
    if (boards.length === 0) return;
    if (!deps.createBoard || !deps.addToBoard) {
        for (const candidate of boards) {
            const b = candidate as ArchiveBoard;
            const name = b && typeof b.title === 'string' && b.title ? b.title : '(board)';
            recordSkip(result, 'board', name, 'board import unavailable');
        }
        return;
    }
    for (const candidate of boards) {
        const b = candidate as ArchiveBoard;
        if (!b || typeof b.title !== 'string') {
            recordSkip(result, 'board', '(board)', 'missing title');
            continue;
        }
        try {
            const created = await deps.createBoard(b.title);
            result.boards += 1;
            for (const e of b.entries ?? []) {
                if (!e || typeof e.articleId !== 'string') {
                    recordSkip(result, 'board entry', b.title, 'entry missing article id');
                    continue;
                }
                try {
                    await deps.addToBoard!(created.id, e.articleId);
                    if (e.note && deps.setBoardNote) await deps.setBoardNote(created.id, e.articleId, e.note);
                    result.boardEntries += 1;
                } catch (err) {
                    recordSkip(result, 'board entry', `${b.title}: ${e.articleId}`, errReason(err));
                }
            }
        } catch (err) {
            recordSkip(result, 'board', b.title, errReason(err));
        }
    }
}

async function importSettings(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    if (!archive.settings || typeof archive.settings !== 'object' || Array.isArray(archive.settings)) return;
    if (!deps.applySettings) {
        recordSkip(result, 'settings', '(settings)', 'settings import unavailable');
        return;
    }
    try {
        await deps.applySettings(archive.settings as Record<string, unknown>);
        result.settings = 1;
    } catch (err) {
        recordSkip(result, 'settings', '(settings)', errReason(err));
    }
}

/** Human-readable import report: counts first, then every skipped item. */
export function formatImportReport(result: ArchiveImportResult): string {
    const interests = result.interests > 0 ? `, ${result.interests} interests` : '';
    const conflicts =
        result.interestConflicts.length > 0 ? `, ${result.interestConflicts.length} local interest conflicts kept` : '';
    const lines = [
        `Imported ${result.folders} folders, ${result.feeds} feeds, ${result.searches} searches, ${result.rules} mute rules, ${result.starred} stars, ${result.boards} boards, ${result.settings} settings${interests}${conflicts}.`,
    ];
    if (result.skipped > 0) {
        lines.push('', `Skipped ${result.skipped} item${result.skipped === 1 ? '' : 's'}:`);
        for (const detail of result.details) lines.push(`- [${detail.kind}] ${detail.name} — ${detail.reason}`);
        const omitted = result.skipped - result.details.length;
        if (omitted > 0) lines.push(`- …and ${omitted} more`);
    }
    return lines.join('\n');
}

export async function importArchive(archive: LibraryArchive, deps: ArchiveImportDeps): Promise<ArchiveImportResult> {
    const result: ArchiveImportResult = {
        folders: 0,
        feeds: 0,
        searches: 0,
        rules: 0,
        starred: 0,
        boards: 0,
        boardEntries: 0,
        settings: 0,
        interests: 0,
        interestConflicts: [],
        skipped: 0,
        details: [],
    };
    const maps = await importFolders(archive, deps, result);
    await importFeeds(archive, maps, deps, result);
    await importSearches(archive, maps, deps, result);
    importMuteRules(archive, maps, deps, result);
    await importStarred(archive, deps, result);
    await importBoards(archive, deps, result);
    await importSettings(archive, deps, result);
    await importReport(archive, deps, result);
    return result;
}
