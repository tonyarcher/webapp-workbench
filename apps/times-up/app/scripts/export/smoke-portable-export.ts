// D3: JSON archive and line-separated text mirror of the reader's library.
import {
    ARCHIVE_VERSION,
    archiveToText,
    buildArchive,
    parseArchive,
    textToArchive,
} from '../../src/services/export/portable-export';
import type { InterestImportReport } from '../../src/services/api/system/api-interests';
import type { Feed, Folder, SavedSearch } from '../../src/packages/core/types';
import { assert } from '../smoke-assert';

const folders: Folder[] = [
    { id: 'f1', title: 'World', createdAt: 1 },
    { id: 'f2', title: 'Tech, News', createdAt: 2 },
];
const feeds: Feed[] = [
    {
        id: 'feed1',
        title: 'Reuters',
        url: 'https://example.com/feed',
        folderIds: ['f1'],
        unread: 0,
        addedAt: 1,
    },
    {
        id: 'feed2',
        title: 'Verge',
        url: 'https://example.com/verge',
        siteUrl: 'https://example.com',
        folderIds: ['f2', 'f1'],
        unread: 0,
        addedAt: 2,
    },
];
const searches: SavedSearch[] = [
    {
        id: 's1',
        title: 'Battery',
        query: 'battery grid',
        scopeKind: 'folder',
        scopeId: 'f2',
        createdAt: 1,
        unread: 0,
        alert: true,
    },
];

const interestReport: InterestImportReport = {
    version: 1,
    generatedAt: 1,
    rows: [
        {
            kind: 'SOURCE',
            label: 'C:\\\tNews',
            key: 'news',
            decision: 'accepted',
            reason: 'import',
            weight: 1,
            host: 'example.com',
            feedUrl: 'https://example.com/feed',
        },
    ],
};
const archive = buildArchive(folders, feeds, searches, [], new Date('2026-11-23T00:00:00Z'), interestReport);

assert(archive.version === ARCHIVE_VERSION, 'archive is versioned');
assert(archive.folders.length === 2 && archive.feeds.length === 2, 'archive holds folders and feeds');
assert(archive.feeds[0]?.folders[0] === 'World', 'folder ids become titles');
assert(archive.savedSearches[0]?.alert === true, 'alert flag survives the archive');
const json = JSON.stringify(archive);
assert(JSON.parse(json).feeds[1].siteUrl === 'https://example.com', 'JSON round trip keeps siteUrl');

const text = archiveToText(archive);
assert(text.split('\n').filter(Boolean)[0]?.startsWith('version\t') === true, 'text format is line separated');
assert(text.includes('folder\tf2\tTech\\, News'), 'text escapes commas in a title');
assert(text.includes('feed\tfeed2\tVerge'), 'text holds one feed per line');
const parsed = textToArchive(text);
assert(parsed !== null, 'text archive parses');
assert(parsed?.folders[1]?.title === 'Tech, News', 'escaped commas survive text round trip');
assert(parsed?.feeds[1]?.folders.join(',') === 'Tech, News,World', 'multi-folder feed survives text');
assert(parsed?.savedSearches[0]?.alert === true, 'text keeps the alert flag');
assert(
    JSON.stringify(parsed?.interestReport) === JSON.stringify(interestReport),
    'text archive keeps the interest report',
);
const parsedJson = parseArchive(JSON.stringify(archive));
assert(
    JSON.stringify(parsedJson?.interestReport) === JSON.stringify(interestReport),
    'JSON archive keeps the interest report',
);
const futureReport = { ...archive, interestReport: { ...interestReport, version: 2 } };
assert(parseArchive(JSON.stringify(futureReport)) === null, 'future report versions reject the JSON archive');
assert(textToArchive(archiveToText(futureReport)) === null, 'future report versions reject the text archive');
const malformedReport = {
    ...archive,
    interestReport: { ...interestReport, rows: [{ ...interestReport.rows[0]!, weight: 'bad' }] },
};
assert(parseArchive(JSON.stringify(malformedReport)) === null, 'malformed report rows reject the JSON archive');
assert(textToArchive('version\t99\n') === null, 'unknown versions are rejected');
