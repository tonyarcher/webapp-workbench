import { loadMuteRules, saveMuteRules } from '../../src/services/filters/mute-rules';
// Synced UI settings: the account-owned map that follows the reader across
// devices. Unknown keys and wrong-shaped values never reach storage.
import {
    applySyncedSettings,
    clearSyncedSettings,
    collectSyncedSettings,
    pullSettings,
    pushSettingsNow,
} from '../../src/services/syncing/settings-sync';
import {
    loadHideReadByFolder,
    loadIgnoredFolders,
    saveHideReadByFolder,
} from '../../src/web-components/source-list/render/source-list-settings';
import {
    loadInterestingOrder,
    loadInterestingShadow,
    saveInterestingShadow,
} from '../../src/services/interests/interesting-settings';
import { loadFeedSort, saveFeedSort } from '../../src/web-components/source-list/render/source-list-settings';
import {
    loadSidebarSections,
    saveSidebarSections,
} from '../../src/web-components/source-list/render/source-list-sections';
import { loadTodaySettings } from '../../src/services/brief/today-settings';
import {
    readDefaultViewSettings,
    readViewSettings,
} from '../../src/web-components/article-list/view/article-list-settings';
import { loadQuietHours } from '../../src/services/alerts/quiet-hours';
import { loadViewsOrder, saveViewsOrder } from '../../src/services/views-order';
import {
    folderMenuUnreadOnlyAction,
    interestingIncludeAction,
    sidebarSectionToggleAction,
} from '../../src/web-components/source-list/interaction/source-list-actions';
import type { ActionHost } from '../../src/web-components/source-list/interaction/source-list-actions';
import { assert } from '../smoke-assert';

const QUIET_START_MINUTE_LATE = 1380;
const TODAY_PER_FOLDER_SETTING = 3;
const VALID_SETTING_KEY_COUNT = 10;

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

// ---- apply ignores the unknown and the misshapen ----
assert(applySyncedSettings(null).length === 0, 'a null map applies nothing');
assert(applySyncedSettings({ 'sidebar-width': 280 }).length === 0, 'unknown keys are ignored');
assert(
    applySyncedSettings({ 'feed-sort': 'sideways', 'views-order': 'nope' }).length === 0,
    'wrong-shaped values are ignored',
);
assert(loadFeedSort() === 'alpha', 'a rejected feed sort leaves the default');

// ---- a server map round-trips through the normal savers ----
const applied = applySyncedSettings({
    'interesting-shadow': { f1: true, f2: 'yes' },
    'interesting-order': ['f1'],
    'feed-sort': 'unread',
    'views-order': ['today', 'all'],
    'sidebar-sections': {
        today: false,
        'folder:f1': false,
        'feed:fd1': false,
        'saved-search:s1': false,
        'interesting-folder:f1': false,
        beats: false,
    },
    'hide-read-by-folder': { f1: true },
    'ignored-folders': { f9: false },
    'today-settings': { excludedFolderIds: ['f1'], perFolder: 3, listView: 'cards' },
    'view-settings': {
        'folder:f1': {
            listView: 'cards',
            sort: 'newest',
            pageSize: 50,
            maxCardCols: 4,
            unreadOnly: true,
            hideRead: false,
            markOnScroll: true,
            priorityOnly: false,
        },
    },
    'default-view-settings': { listView: 'headline', sort: 'oldest' },
});
assert(applied.length === VALID_SETTING_KEY_COUNT, 'every valid key applies');

{
    const rule = { id: 'r1', terms: ['sponsor'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } };
    const appliedRules = applySyncedSettings({ 'mute-rules': [rule, { bad: true }, { id: '', terms: ['dropped'] }] });
    assert(appliedRules.includes('mute-rules'), 'mute-rules applies from a settings pull');
    const collected = collectSyncedSettings()['mute-rules'] as Array<{ id: string }>;
    assert(collected.length === 1 && collected[0]!.id === 'r1', 'synced mute rules are normalized and deduped');
    const rejected = applySyncedSettings({ 'mute-rules': { not: 'an array' } });
    assert(!rejected.includes('mute-rules'), 'wrong-shaped mute-rules are ignored');
    saveMuteRules([]);
}
assert(loadInterestingShadow()['f1'] === true, 'shadow applies');
assert(!('f2' in loadInterestingShadow()), 'non-true shadow entries are dropped');
assert(loadInterestingOrder().join(',') === 'f1', 'interesting order applies');
assert(loadFeedSort() === 'unread', 'feed sort applies');
assert(loadViewsOrder()[0] === 'today', 'views order applies');
assert(loadSidebarSections()['folder:f1'] === false, 'hidden folder row applies');
assert(loadSidebarSections()['feed:fd1'] === false, 'hidden feed row applies');
assert(loadSidebarSections()['saved-search:s1'] === false, 'hidden saved search row applies');
assert(loadSidebarSections()['interesting-folder:f1'] === false, 'hidden Interesting folder row applies');
assert(loadSidebarSections()['today'] === false, 'hidden view row applies');
assert(loadHideReadByFolder()['f1'] === true, 'hide-read applies');
assert(loadIgnoredFolders()['f9'] === false, 'ignored folders applies');
assert(loadTodaySettings().perFolder === TODAY_PER_FOLDER_SETTING, 'today settings apply');
assert(readViewSettings()['folder:f1']?.listView === 'cards', 'per-view settings apply');
assert(readDefaultViewSettings().listView === 'headline', 'default view settings apply');
assert(loadQuietHours().enabled === false, 'quiet hours absent from map stays default');
const quietApplied = applySyncedSettings({
    'quiet-hours': { enabled: true, startMinute: 1380, endMinute: 420, timeZone: 'America/Denver' },
});
assert(quietApplied.includes('quiet-hours'), 'quiet hours apply as a synced key');
assert(loadQuietHours().startMinute === QUIET_START_MINUTE_LATE, 'quiet start minute applies');
assert(loadQuietHours().timeZone === 'America/Denver', 'quiet time zone applies');
assert(
    (collectSyncedSettings()['quiet-hours'] as Record<string, unknown>)['timeZone'] === 'America/Denver',
    'collect reads back the quiet zone',
);

// ---- collect reads back what the savers wrote ----
saveFeedSort('alpha');
saveViewsOrder(['all', 'today']);
saveHideReadByFolder({});
const collected = collectSyncedSettings();
assert(collected['feed-sort'] === 'alpha', 'collect reads the feed sort');
assert((collected['views-order'] as string[]).slice(0, 2).join(',') === 'all,today', 'collect reads the views order');
assert(
    (collected['sidebar-sections'] as Record<string, boolean>)['feed:fd1'] === false,
    'collect reads the hidden sidebar rows',
);

// ---- the folder toggles persist off as well as on ----
const menuHost = {
    libraryData: { folders: [{ id: 'f1' }], feeds: [], savedSearches: [] },
    hideReadByFolder: {},
    interestingShadow: {},
    interestingOrder: [],
    folderMenuFolder: () => ({ id: 'f1', title: 'Tech' }),
} as unknown as ActionHost;
interestingIncludeAction(menuHost, 'f1', true);
assert(menuHost.interestingShadow['f1'] === true, 'enabling Interesting sticks on');
assert(JSON.parse(mem.get('times-up:interesting-shadow') ?? '{}')['f1'] === true, 'enabling Interesting persists');
interestingIncludeAction(menuHost, 'f1', false);
assert(!('f1' in menuHost.interestingShadow), 'disabling Interesting sticks off');
assert(!('f1' in JSON.parse(mem.get('times-up:interesting-shadow') ?? '{}')), 'disabling Interesting persists off');
folderMenuUnreadOnlyAction(menuHost, new CustomEvent('unread-only-change', { detail: false }));
assert(menuHost.hideReadByFolder['f1'] === false, 'hide-read off persists as false');
const sidebarHost = { ...menuHost, sidebarSections: {} } as unknown as ActionHost;
sidebarSectionToggleAction(sidebarHost, 'feed:fd1', false);
assert(sidebarHost.sidebarSections['feed:fd1'] === false, 'hiding a feed row updates the host map');
assert(loadSidebarSections()['feed:fd1'] === false, 'hiding a feed row persists to synced storage');
sidebarSectionToggleAction(sidebarHost, 'feed:fd1', true);
assert(!('feed:fd1' in sidebarHost.sidebarSections), 'showing a feed row removes the hidden key');
assert(!('feed:fd1' in loadSidebarSections()), 'showing a feed row persists the removal');
saveSidebarSections({});

// ---- sign-out clearing drops every synced key ----
saveInterestingShadow({ f1: true });
saveMuteRules([{ id: 'r1', terms: ['sponsor'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } }]);
clearSyncedSettings();
for (const key of [
    'times-up:interesting-shadow',
    'times-up:interesting-order',
    'times-up:interesting-strictness',
    'times-up:interesting-unread-only',
    'times-up:view-settings',
    'times-up:default-view-settings',
    'times-up:sidebar-sections',
    'times-up:views-order',
    'times-up:feed-sort',
    'times-up:today-settings',
    'times-up:hide-read-by-folder',
    'times-up:ignored-folders',
    'times-up:mute-rules',
    'times-up:quiet-hours',
]) {
    assert(!mem.has(key), `clearing removes ${key}`);
}
assert(loadMuteRules().length === 0, 'sign-out clears synced mute rules');
assert(loadInterestingShadow()['f1'] !== true, 'cleared shadow reads back empty');

// ---- a local change during a pull must not be clobbered by the stale response ----
const {
    scheduleSettingsPush,
    hasPendingSettingsPush,
    hasUnsyncedSettingsChange,
    markSettingsSynced,
    settingsGeneration,
    withSettingsPushSuppressed,
    cancelSettingsPush,
    clearSettingsDirtyMarker,
} = await import('../../src/services/alerts/settings-push');
const genBefore = settingsGeneration();
assert(!hasPendingSettingsPush(), 'no push is pending before a local change');
const priorWindow = (globalThis as { window?: unknown }).window;
const priorDispatch = (globalThis as { dispatchEvent?: unknown }).dispatchEvent;
(globalThis as { window?: unknown; dispatchEvent?: (e: Event) => boolean }).window = globalThis;
(globalThis as { dispatchEvent?: (e: Event) => boolean }).dispatchEvent = () => true;
try {
    scheduleSettingsPush();
    const genAfterChange = settingsGeneration();
    assert(genAfterChange > genBefore, 'a local change bumps the settings generation');
    assert(hasPendingSettingsPush(), 'a local change leaves a push pending');
    assert(hasUnsyncedSettingsChange(), 'a local change is marked unsynced');

    // The pull path applies server state under suppression so it cannot push back.
    withSettingsPushSuppressed(() => {
        applySyncedSettings({ 'interesting-shadow': { stale: true } });
        scheduleSettingsPush(); // would push back if not suppressed
    });
    assert(settingsGeneration() === genAfterChange, 'suppressed apply does not bump generation or schedule push-back');
    assert(hasPendingSettingsPush(), 'suppressed apply leaves the original pending push intact');

    // In-flight push window: timer is gone but push not confirmed yet.
    cancelSettingsPush();
    assert(!hasPendingSettingsPush(), 'cancelled timer clears the pending push timer');
    assert(hasUnsyncedSettingsChange(), 'unsynced marker survives the in-flight push window');
    assert(localStorage.getItem('times-up:settings-dirty') === '1', 'dirty marker persists in localStorage for reload');

    // Failed push leaves the dirty marker so a later pull cannot overwrite it.
    // (markSettingsSynced not called)
    assert(hasUnsyncedSettingsChange(), 'failed/unfinished push leaves local change unsynced');

    // A successful push of the latest generation clears the dirty marker.
    markSettingsSynced(genAfterChange);
    assert(!hasUnsyncedSettingsChange(), 'successful push clears the unsynced marker');
    assert(
        localStorage.getItem('times-up:settings-dirty') === null,
        'successful push clears the persisted dirty marker',
    );

    // A stale success (older generation) must not clear a newer unsynced change.
    scheduleSettingsPush();
    const genNewer = settingsGeneration();
    cancelSettingsPush();
    markSettingsSynced(genAfterChange);
    assert(hasUnsyncedSettingsChange(), 'stale push success does not clear a newer local change');
    markSettingsSynced(genNewer);
    assert(!hasUnsyncedSettingsChange(), 'latest push success clears the newer local change');

    // Sign-out/reset clears stale dirty state.
    scheduleSettingsPush();
    cancelSettingsPush();
    assert(hasUnsyncedSettingsChange(), 'dirty marker set before reset');
    clearSettingsDirtyMarker();
    assert(!hasUnsyncedSettingsChange(), 'reset clears unsynced marker');
    assert(localStorage.getItem('times-up:settings-dirty') === null, 'reset clears persisted dirty marker');
} finally {
    cancelSettingsPush(); // drop any pending timer so later cleanup doesn't trigger a late push
    if (priorWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = priorWindow;
    if (priorDispatch === undefined) delete (globalThis as { dispatchEvent?: unknown }).dispatchEvent;
    else (globalThis as { dispatchEvent?: unknown }).dispatchEvent = priorDispatch;
}

// ---- reload reconciliation: persisted marker alone means unsynced ----
clearSettingsDirtyMarker();
localStorage.setItem('times-up:settings-dirty', '1');
assert(hasUnsyncedSettingsChange(), 'persisted dirty marker alone blocks stale pull on reload');
markSettingsSynced(settingsGeneration());
assert(!hasUnsyncedSettingsChange(), 'successful push clears persisted reload marker');
assert(localStorage.getItem('times-up:settings-dirty') === null, 'reload marker removed after sync');

// ---- the transport never throws; offline just warns and retries later ----
await pushSettingsNow();
assert(true, 'push without a session resolves instead of throwing');
await pullSettings();
assert(true, 'pull without a session resolves instead of throwing');

if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
else delete (globalThis as Record<string, unknown>)['localStorage'];
