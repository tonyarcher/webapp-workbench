// Settings pruning after folder/feed/search/board deletes and library
// reloads, plus server view-settings deletions and pull event propagation.
import { assert } from '../../smoke-assert';
import { applySyncedSettings, pullSettings, pushSettingsNow } from '../../../src/services/syncing/settings-sync';
import {
    pruneSettingsAgainstLastLibrary,
    pruneSettingsAgainstLibrary,
    pruneSettingsForRemoved,
    resetSettingsPruneLibrary,
} from '../../../src/services/syncing/settings/settings-prune-sync';
import { viewSettingsSyncPatch } from '../../../src/services/syncing/settings/settings-prune';
import {
    loadInterestingOrder,
    loadInterestingShadow,
    loadInterestingStrictnessMap,
} from '../../../src/services/interests/interesting-settings';
import { loadTodaySettings } from '../../../src/services/brief/today-settings';
import {
    loadHideReadByFolder,
    loadIgnoredFolders,
} from '../../../src/web-components/source-list/render/source-list-settings';
import { loadSidebarSections } from '../../../src/web-components/source-list/render/source-list-sections';
import { loadBeatSettings } from '../../../src/services/beats/beats';
import { loadReadingDepthSettings } from '../../../src/services/content/reading-depth';
import { readViewSettings } from '../../../src/web-components/article-list/view/article-list-settings';
import { cancelSettingsPush, clearSettingsDirtyMarker } from '../../../src/services/alerts/settings-push';
import { clearDeletedViewKeys } from '../../../src/services/syncing/settings/view-setting-deletions';

const MILLIS_PER_SECOND = 1000;
const TOKEN_TTL_SECONDS = 3600;
const TODAY_PER_FOLDER = 3;
const BEST_INTERESTING_PAGE_SIZE = 20;
const mem = new Map<string, string>();
const priorStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
    value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    },
    configurable: true,
});

const folderView = {
    listView: 'cards',
    sort: 'newest',
    pageSize: 50,
    maxCardCols: 4,
    unreadOnly: false,
    hideRead: false,
    markOnScroll: false,
    priorityOnly: false,
};

applySyncedSettings({
    'interesting-shadow': { f1: true, f2: true },
    'interesting-order': ['f1', 'f2'],
    'interesting-strictness': { f1: 50, f2: 60 },
    'today-settings': { excludedFolderIds: ['f1', 'f2'], perFolder: 5, listView: 'cards' },
    'hide-read-by-folder': { f1: true, f2: true },
    'ignored-folders': { f1: false, f2: true },
    'reading-depth': { default: 'standard', folders: { f1: 'deep', f2: 'skim' } },
    beats: {
        beats: [{ id: 'b1', name: 'Beat', folderIds: ['f1', 'f2'], boardIds: ['bd1', 'bd2'] }],
        activeBeatId: 'b1',
    },
    'view-settings': {
        'folder:f1': folderView,
        'folder:f2': folderView,
        'feed:fd1': folderView,
        'feed:fd2': folderView,
        'interesting:f1': folderView,
        'interesting:best': { ...folderView, hideRead: true, pageSize: 20 },
        'saved-search:s1': folderView,
        'saved-search:s2': folderView,
    },
    'sidebar-sections': {
        all: false,
        'folder:f1': false,
        'folder:f2': false,
        'feed:fd1': false,
        'feed:fd2': false,
        'saved-search:s1': false,
        'saved-search:s2': false,
        'interesting-folder:f1': false,
        'interesting-folder:f2': false,
        'interesting-folder:best': false,
    },
});

const events: string[] = [];
const priorWindow = (globalThis as { window?: unknown }).window;
const priorDispatch = (globalThis as { dispatchEvent?: unknown }).dispatchEvent;
(globalThis as { window?: unknown; dispatchEvent?: (e: Event) => boolean }).window = globalThis;
(globalThis as { dispatchEvent?: (e: Event) => boolean }).dispatchEvent = (e: Event) => {
    events.push(e.type);
    return true;
};

try {
    const changed = pruneSettingsForRemoved({
        folderIds: ['f1'],
        feedIds: ['fd1'],
        savedSearchIds: ['s1'],
        boardIds: ['bd1'],
    });
    assert(changed, 'removing entities changes settings');

    const shadow = loadInterestingShadow();
    assert(shadow['f2'] === true && !('f1' in shadow), 'shadow drops deleted folders only');
    assert(loadInterestingOrder().join(',') === 'f2', 'interesting order drops deleted folders');
    const strictness = loadInterestingStrictnessMap();
    assert(strictness['f2'] === 60 && !('f1' in strictness), 'strictness drops deleted folders');
    assert(loadTodaySettings().excludedFolderIds.join(',') === 'f2', 'today exclusions drop deleted folders');
    const hideRead = loadHideReadByFolder();
    assert(hideRead['f2'] === true && !('f1' in hideRead), 'hide-read drops deleted folders');
    const ignored = loadIgnoredFolders();
    assert(ignored['f2'] === true && !('f1' in ignored), 'ignored drops deleted folders');
    const depth = loadReadingDepthSettings();
    assert(
        depth.folders['f2'] === 'skim' && !('f1' in depth.folders) && depth.default === 'standard',
        'reading depth drops deleted folders',
    );
    const beats = loadBeatSettings();
    assert(beats.beats[0]?.folderIds.join(',') === 'f2', 'beats drop deleted folders');
    assert(beats.beats[0]?.boardIds.join(',') === 'bd2', 'beats drop deleted boards');
    const views = readViewSettings();
    assert(!('folder:f1' in views) && 'folder:f2' in views, 'folder view settings drop deleted folders');
    assert(!('feed:fd1' in views) && 'feed:fd2' in views, 'feed view settings drop deleted feeds');
    assert(!('interesting:f1' in views), 'interesting view settings drop deleted folders');
    assert(
        views['interesting:best']?.hideRead === true &&
            views['interesting:best']?.pageSize === BEST_INTERESTING_PAGE_SIZE,
        'synthetic Best of Interesting view settings survive pruning',
    );
    assert(
        !('saved-search:s1' in views) && 'saved-search:s2' in views,
        'saved search view settings drop deleted searches',
    );
    const sections = loadSidebarSections();
    assert(sections['all'] === false, 'static sidebar rows survive pruning');
    assert(!('folder:f1' in sections) && 'folder:f2' in sections, 'sidebar folder rows drop deleted folders');
    assert(sections['interesting-folder:best'] === false, 'synthetic Best of Interesting sidebar row survives pruning');
    assert(!('feed:fd1' in sections) && 'feed:fd2' in sections, 'sidebar feed rows drop deleted feeds');
    assert(
        !('saved-search:s1' in sections) && 'saved-search:s2' in sections,
        'sidebar saved-search rows drop deleted searches',
    );
    assert(
        !('interesting-folder:f1' in sections) && 'interesting-folder:f2' in sections,
        'sidebar Interesting rows drop deleted folders',
    );
    assert(events.includes('today-settings-changed'), 'pruning Today settings announces the change');
    assert(events.includes('view-settings-changed'), 'pruning view settings announces the change');
    assert(events.includes('settings-synced'), 'pruning announces synced settings changed');

    // A second prune with no dead entities leaves everything untouched.
    const unchanged = pruneSettingsForRemoved({ folderIds: ['nope'] });
    assert(!unchanged, 'pruning unknown ids does not write');

    // Library reconciliation after a server pull drops stale ids from the
    // account's other device once the full library is known.
    resetSettingsPruneLibrary();
    const lib = { folders: [{ id: 'f2' }], feeds: [{ id: 'fd2' }], savedSearches: [{ id: 's2' }] };
    applySyncedSettings({
        'interesting-shadow': { f2: true, f9: true },
        'sidebar-sections': { 'folder:f9': false, 'feed:fd9': false, 'saved-search:s9': false },
        'view-settings': {
            'folder:f9': folderView,
            'folder:f2': folderView,
            'feed:fd9': folderView,
            'saved-search:s9': folderView,
        },
    });
    assert(pruneSettingsAgainstLibrary(lib), 'library reconciliation drops stale settings');
    assert(
        !('f9' in loadInterestingShadow()) && loadInterestingShadow()['f2'] === true,
        'library reconciliation keeps live rows',
    );
    assert(
        !('folder:f9' in loadSidebarSections()) && !('feed:fd9' in loadSidebarSections()),
        'library reconciliation drops stale sidebar rows',
    );
    assert(
        !('folder:f9' in readViewSettings()) && 'folder:f2' in readViewSettings(),
        'library reconciliation drops stale views',
    );
    applySyncedSettings({
        'interesting-shadow': { f1: true, f2: true },
        'view-settings': { 'folder:f1': folderView, 'folder:f2': folderView },
    });
    assert(pruneSettingsAgainstLastLibrary(), 'pull reconciliation uses the last complete library');
    assert(
        !('f1' in loadInterestingShadow()) && loadInterestingShadow()['f2'] === true,
        'pull reconciliation keeps live folders',
    );
    assert(
        !('folder:f1' in readViewSettings()) && 'folder:f2' in readViewSettings(),
        'pull reconciliation keeps live view settings',
    );

    // Emptying the local view map must tell the server to delete old rows.
    const patch = viewSettingsSyncPatch({ default: folderView }, ['feed:old', 'default']);
    assert(patch['feed:old'] === null, 'view settings sync patch deletes rows missing locally');
    assert(patch['default'] !== null, 'view settings sync patch keeps local rows that still exist');

    // Pulling Today settings notifies an open Today view.
    events.length = 0;
    const serverSettings = { 'today-settings': { excludedFolderIds: ['f2'], perFolder: 3, listView: 'medium' } };
    const priorFetch = globalThis.fetch;
    let viewPutBody: { settings?: Record<string, unknown> } | null = null;
    const savedViewPatch = () => viewPutBody;
    let viewGetBody: unknown = { settings: { default: folderView, 'feed:stale': folderView } };
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/view-settings') && (init?.method ?? 'GET') === 'GET') {
            return Response.json(viewGetBody);
        }
        if (url.includes('/view-settings') && init?.method === 'PUT') {
            viewPutBody = JSON.parse(String(init.body ?? '{}')) as { settings?: Record<string, unknown> };
            return Response.json({ settings: {} });
        }
        if (url.includes('/settings') && (init?.method ?? 'GET') === 'GET') {
            return Response.json({ settings: serverSettings });
        }
        if (url.includes('/settings') && init?.method === 'PUT') {
            return Response.json({ settings: serverSettings });
        }
        return new Response('{}', { status: 404 });
    }) as typeof fetch;
    const b64url = (value: string): string => Buffer.from(value, 'utf8').toString('base64url');
    const exp = Math.floor(Date.now() / MILLIS_PER_SECOND) + TOKEN_TTL_SECONDS;
    const token = [b64url('{"alg":"RS256"}'), b64url(JSON.stringify({ sub: 'u-prune', exp })), 'sig'].join('.');
    mem.set('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
    clearSettingsDirtyMarker();
    events.length = 0;
    await pullSettings();
    assert(events.includes('today-settings-changed'), 'pulling Today settings notifies the open Today view');
    assert(loadTodaySettings().perFolder === TODAY_PER_FOLDER, 'pulled Today settings apply locally');
    assert(!('feed:stale' in readViewSettings()), 'pull reconciliation drops a stale view row');
    await pushSettingsNow();
    assert(savedViewPatch()?.settings?.['feed:stale'] === null, 'pushing settings deletes the stale server view row');

    // A malformed view-settings response is not an empty server map: local rows
    // must survive and must not be tombstoned for deletion.
    applySyncedSettings({ 'view-settings': { 'folder:f2': folderView } });
    clearSettingsDirtyMarker();
    clearDeletedViewKeys();
    viewGetBody = {};
    viewPutBody = null;
    await pullSettings();
    assert('folder:f2' in readViewSettings(), 'malformed view-settings response keeps local rows');
    await pushSettingsNow();
    assert(
        savedViewPatch()?.settings?.['folder:f2'] !== null && savedViewPatch()?.settings?.['folder:f2'] !== undefined,
        'malformed response does not tombstone local rows for deletion',
    );
    globalThis.fetch = priorFetch;
} finally {
    cancelSettingsPush();
    clearSettingsDirtyMarker();
    resetSettingsPruneLibrary();
    if (priorWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = priorWindow;
    if (priorDispatch === undefined) delete (globalThis as { dispatchEvent?: unknown }).dispatchEvent;
    else (globalThis as { dispatchEvent?: unknown }).dispatchEvent = priorDispatch;
    if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
    else delete (globalThis as Record<string, unknown>)['localStorage'];
}
