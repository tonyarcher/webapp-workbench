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
        } catch {
            result.skipped += 1;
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
        } catch {
            result.skipped += 1;
        }
    }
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
                result.skipped += 1;
                continue;
            }
            const search = candidate as Record<string, unknown>;
            if (
                typeof search['title'] !== 'string' ||
                typeof search['query'] !== 'string' ||
                typeof search['scopeKind'] !== 'string' ||
                (search['scopeId'] != null && typeof search['scopeId'] !== 'string')
            ) {
                result.skipped += 1;
                continue;
            }
            const scopeId = scopeIdFor(search['scopeKind'], search['scopeId'] as string | undefined, maps);
            if (search['scopeId'] && !scopeId) {
                result.skipped += 1;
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
        } catch {
            result.skipped += 1;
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

function importMuteRules(archive: LibraryArchive, maps: IdMaps, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    const rules: MuteRule[] = [];
    for (const candidate of archive.muteRules as unknown[]) {
        try {
            if (!validMuteRule(candidate)) {
                result.skipped += 1;
                continue;
            }
            const mode = candidate.mode === 'pattern' ? 'pattern' : 'plain';
            if (candidate.scope.kind === 'folders') {
                const folderIds = candidate.scope.folderIds
                    .map((id) => maps.foldersByOldId.get(id))
                    .filter((id): id is string => !!id);
                if (folderIds.length !== candidate.scope.folderIds.length) {
                    result.skipped += 1;
                    continue;
                }
                rules.push({ ...candidate, mode, scope: { kind: 'folders', folderIds } });
            } else {
                rules.push({ ...candidate, mode });
            }
        } catch {
            result.skipped += 1;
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
            result.skipped += 1;
            return;
        }
        const imported = await deps.importInterestReport(report);
        result.interests = imported.imported;
        result.interestConflicts = imported.conflicts;
    } catch {
        result.skipped += 1;
    }
}

async function importStarred(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    const items = (archive.starredArticles ?? []) as unknown[];
    if (items.length === 0) return;
    if (!deps.starArticles) {
        result.skipped += items.length;
        return;
    }
    const ids: string[] = [];
    for (const item of items) {
        const a = item as ArchiveStarredArticle;
        if (a && typeof a.articleId === 'string' && a.articleId) ids.push(a.articleId);
        else result.skipped += 1;
    }
    if (ids.length) {
        try {
            await deps.starArticles(ids);
            result.starred = ids.length;
        } catch {
            result.skipped += ids.length;
        }
    }
}

async function importBoards(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    const boards = (archive.boards ?? []) as unknown[];
    if (boards.length === 0) return;
    if (!deps.createBoard || !deps.addToBoard) {
        result.skipped += boards.length;
        return;
    }
    for (const candidate of boards) {
        const b = candidate as ArchiveBoard;
        if (!b || typeof b.title !== 'string') {
            result.skipped += 1;
            continue;
        }
        try {
            const created = await deps.createBoard(b.title);
            result.boards += 1;
            for (const e of b.entries ?? []) {
                if (!e || typeof e.articleId !== 'string') {
                    result.skipped += 1;
                    continue;
                }
                try {
                    await deps.addToBoard!(created.id, e.articleId);
                    if (e.note && deps.setBoardNote) await deps.setBoardNote(created.id, e.articleId, e.note);
                    result.boardEntries += 1;
                } catch {
                    result.skipped += 1;
                }
            }
        } catch {
            result.skipped += 1;
        }
    }
}

async function importSettings(archive: LibraryArchive, deps: ArchiveImportDeps, result: ArchiveImportResult) {
    if (!archive.settings || typeof archive.settings !== 'object' || Array.isArray(archive.settings)) return;
    if (!deps.applySettings) {
        result.skipped += 1;
        return;
    }
    try {
        await deps.applySettings(archive.settings as Record<string, unknown>);
        result.settings = 1;
    } catch {
        result.skipped += 1;
    }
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
