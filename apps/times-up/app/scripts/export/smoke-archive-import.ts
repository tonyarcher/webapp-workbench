// D3 smoke: JSON/text archive parsing and import remap old folder/feed ids to
// the ids created in the destination account.
import { assert } from '../smoke-assert';
import {
    formatImportReport,
    importArchive,
    isArchiveFile,
    type ArchiveImportDeps,
} from '../../src/services/export/archive-import';
import { archiveToText, buildArchive, parseArchive } from '../../src/services/export/portable-export';
import type { Feed, Folder, SavedSearch } from '../../src/packages/core/types';
import type { InterestImportReport } from '../../src/services/api/system/api-interests';
import type { MuteRule } from '../../src/services/filters/mute-rules';

const EXPECTED_MALFORMED_SKIPPED_COUNT = 3;

const folders: Folder[] = [
    { id: 'f1', title: 'World', createdAt: 1 },
    { id: 'f2', title: 'Tech', createdAt: 2 },
];
const feeds: Feed[] = [
    { id: 'feed1', title: 'Reuters', url: 'https://example.com/feed', folderIds: ['f1'], unread: 0, addedAt: 1 },
];
const searches: SavedSearch[] = [
    { id: 's1', title: 'Battery', query: 'battery', scopeKind: 'folder', scopeId: 'f2', createdAt: 1, unread: 0 },
];
const rules: MuteRule[] = [
    {
        id: 'r1',
        terms: ['spam'],
        match: 'title',
        mode: 'plain',
        enabled: true,
        scope: { kind: 'folders', folderIds: ['f1'] },
    },
];
const interestReport: InterestImportReport = {
    version: 1,
    generatedAt: 1,
    rows: [
        {
            kind: 'TOPIC',
            label: 'Energy',
            key: 'energy',
            decision: 'accepted',
            reason: 'import',
            weight: 2,
            host: null,
            feedUrl: null,
            editedAt: 2,
            lastHitAt: 3,
        },
        {
            kind: 'SOURCE',
            label: 'Candidate',
            key: 'candidate',
            decision: 'skipped',
            reason: 'candidate',
            weight: 0,
            host: 'candidate.example.com',
            feedUrl: null,
            skippedAt: 4,
            skipReason: 'not relevant',
        },
    ],
};
const archive = buildArchive(folders, feeds, searches, rules, new Date('2026-11-24T00:00:00Z'), interestReport, {
    starredArticles: [{ articleId: 'a1', title: 'Starred', feedId: 'feed1', feedTitle: 'Reuters' }],
    boards: [
        {
            id: 'b1',
            title: 'Board 1',
            createdAt: 1,
            sortOrder: 0,
            entries: [{ articleId: 'a1', title: 'Starred', note: 'n', addedAt: 1 }],
        },
    ],
    settings: { 'views-order': ['all'] },
});

const json = parseArchive(JSON.stringify(archive));
assert(json !== null, 'JSON archive parses');
const text = parseArchive(archiveToText(archive));
assert(text !== null, 'text archive parses');
assert(parseArchive('{') === null, 'malformed JSON is rejected');
assert(parseArchive('version\t99\n') === null, 'unknown versions are rejected');
assert(isArchiveFile('archive.JSON'), 'uppercase JSON archives are recognized');
assert(isArchiveFile('archive.TXT'), 'uppercase text archives are recognized');
assert(!isArchiveFile('subscriptions.opml'), 'OPML files stay on the OPML path');

const memberships: Array<[string, string[]]> = [];
const createdSearches: Array<{ title: string; scopeId?: string }> = [];
const alerts: Array<[string, boolean]> = [];
let savedRules: MuteRule[] = [];
const importedReports: InterestImportReport[] = [];
const starred: string[] = [];
const boardAdds: Array<[string, string]> = [];
const boardNotes: Array<[string, string, string]> = [];
const appliedSettings: unknown[] = [];
let folderIndex = 0;
let feedIndex = 0;
let searchIndex = 0;

const deps: ArchiveImportDeps = {
    addFolder: async () => ({ id: `new-folder-${++folderIndex}` }),
    addFeed: async () => ({ id: `new-feed-${++feedIndex}` }),
    setFeedFolders: async (feedId, folderIds) => {
        memberships.push([feedId, folderIds]);
    },
    createSavedSearch: async (title, _query, _scopeKind, scopeId) => {
        createdSearches.push({ title, ...(scopeId ? { scopeId } : {}) });
        return { id: `new-search-${++searchIndex}` };
    },
    setSavedSearchAlert: async (id, alert) => {
        alerts.push([id, alert]);
    },
    saveMuteRules: (next) => {
        savedRules = next;
    },
    importInterestReport: async (report) => {
        importedReports.push(report);
        return { imported: report.rows.length, conflicts: [] };
    },
    starArticles: async (ids) => {
        starred.push(...ids);
    },
    createBoard: async (title) => ({ id: `board-${title}` }),
    addToBoard: async (boardId, articleId) => {
        boardAdds.push([boardId, articleId]);
    },
    setBoardNote: async (boardId, articleId, note) => {
        boardNotes.push([boardId, articleId, note]);
    },
    applySettings: (settings) => {
        appliedSettings.push(settings);
    },
};

const result = await importArchive(archive, deps);
assert(
    result.folders === 2 &&
        result.feeds === 1 &&
        result.searches === 1 &&
        result.rules === 1 &&
        result.interests === 2 &&
        result.starred === 1 &&
        result.boards === 1 &&
        result.boardEntries === 1 &&
        result.settings === 1,
    'import counts each record',
);
assert(starred[0] === 'a1', 'starred articles imported');
assert(boardAdds[0]?.[1] === 'a1', 'board entries imported');
assert(boardNotes[0]?.[2] === 'n', 'board notes imported');
assert((appliedSettings[0] as any)?.['views-order']?.[0] === 'all', 'settings applied');
assert(JSON.stringify(importedReports[0]) === JSON.stringify(interestReport), 'archive imports its interest report');
assert(
    memberships[0]?.[0] === 'new-feed-1' && memberships[0]?.[1][0] === 'new-folder-1',
    'feed folders map to new ids',
);
assert(createdSearches[0]?.scopeId === 'new-folder-2', 'folder-scoped search maps to the new folder');
assert(savedRules[0]?.scope.kind === 'folders', 'folder-scoped mute survives');
assert(
    savedRules[0]?.scope.kind === 'folders' && savedRules[0].scope.folderIds[0] === 'new-folder-1',
    'mute scope maps to the new folder',
);

const conflictResult = await importArchive(archive, {
    ...deps,
    importInterestReport: async () => ({
        imported: 0,
        conflicts: [{ kind: 'TOPIC', key: 'energy', label: 'Local energy', reason: 'local edits' }],
    }),
});
assert(conflictResult.interestConflicts[0]?.label === 'Local energy', 'archive keeps visible interest conflicts');

const legacy = {
    ...archive,
    folders: folders.map(({ title, createdAt }) => ({ title, createdAt })),
    feeds: archive.feeds.map((f) => ({ ...f, id: undefined })),
};
const legacyResult = await importArchive(legacy, deps);
assert(
    legacyResult.skipped === 2,
    `legacy scoped records without source ids are skipped (got ${legacyResult.skipped})`,
);
assert(legacyResult.feeds === 1, 'legacy feeds still import');

const malformed = {
    ...archive,
    savedSearches: [null, archive.savedSearches[0]],
    muteRules: [null, archive.muteRules[0]],
    interestReport: { ...interestReport, version: 2 },
} as unknown as typeof archive;
const malformedResult = await importArchive(malformed, deps);
assert(
    malformedResult.skipped === EXPECTED_MALFORMED_SKIPPED_COUNT,
    'malformed search, mute, and report entries are skipped',
);
assert(
    malformedResult.searches === 1 && malformedResult.rules === 1,
    'valid entries still import after malformed ones',
);
assert(
    malformedResult.details.map((d) => d.kind).join(',') === 'saved search,mute rule,interest report',
    'malformed skips carry per-item kinds',
);
assert(malformedResult.details[0]?.reason === 'invalid saved search entry', 'malformed search skip carries its reason');
assert(
    legacyResult.details.map((d) => d.kind).join(',') === 'saved search,mute rule',
    'legacy scope skips name their kinds',
);
assert(legacyResult.details[0]?.reason === 'scope was not imported', 'legacy search skip explains the scope');
const malformedReport = formatImportReport(malformedResult);
assert(malformedReport.includes('Skipped 3 items:'), 'report lists the skip count');
assert(malformedReport.includes('- [mute rule] (mute rule) — invalid mute rule'), 'report lists per-item skip lines');
assert(formatImportReport(result).includes('Imported 2 folders, 1 feeds'), 'clean import report leads with counts');

console.log('ok: portable archive parsing and id remapping');
