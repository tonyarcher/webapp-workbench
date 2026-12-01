// Synced UI settings: the account-owned map that follows the reader across
// devices. Unknown keys and wrong-shaped values never reach storage.
import {
    applySyncedSettings,
    clearSyncedSettings,
    collectSyncedSettings,
    pullSettings,
    pushSettingsNow,
} from '../src/services/settings-sync';
import {
    loadHideReadByFolder,
    loadIgnoredFolders,
    saveHideReadByFolder,
} from '../src/web-components/source-list/source-list-settings';
import {
    loadInterestingOrder,
    loadInterestingShadow,
    saveInterestingShadow,
} from '../src/services/interesting-settings';
import { loadFeedSort, saveFeedSort } from '../src/web-components/source-list/source-list-settings';
import { loadTodaySettings } from '../src/services/today-settings';
import { loadViewsOrder, saveViewsOrder } from '../src/services/views-order';
import {
    folderMenuShadowAction,
    folderMenuUnreadOnlyAction,
} from '../src/web-components/source-list/source-list-actions';
import type { ActionHost } from '../src/web-components/source-list/source-list-actions';
import { assert } from './smoke-assert';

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
    'hide-read-by-folder': { f1: true },
    'ignored-folders': { f9: false },
    'today-settings': { excludedFolderIds: ['f1'], perFolder: 3, listView: 'cards' },
});
assert(applied.length === 7, 'every valid key applies');
assert(loadInterestingShadow()['f1'] === true, 'shadow applies');
assert(!('f2' in loadInterestingShadow()), 'non-true shadow entries are dropped');
assert(loadInterestingOrder().join(',') === 'f1', 'interesting order applies');
assert(loadFeedSort() === 'unread', 'feed sort applies');
assert(loadViewsOrder()[0] === 'today', 'views order applies');
assert(loadHideReadByFolder()['f1'] === true, 'hide-read applies');
assert(loadIgnoredFolders()['f9'] === false, 'ignored folders applies');
assert(loadTodaySettings().perFolder === 3, 'today settings apply');

// ---- collect reads back what the savers wrote ----
saveFeedSort('alpha');
saveViewsOrder(['all', 'today']);
saveHideReadByFolder({});
const collected = collectSyncedSettings();
assert(collected['feed-sort'] === 'alpha', 'collect reads the feed sort');
assert((collected['views-order'] as string[]).slice(0, 2).join(',') === 'all,today', 'collect reads the views order');

// ---- the folder toggles persist off as well as on ----
const menuHost = {
    libraryData: { folders: [{ id: 'f1' }], feeds: [], savedSearches: [] },
    hideReadByFolder: {},
    interestingShadow: {},
    interestingOrder: [],
    folderMenuFolder: () => ({ id: 'f1', title: 'Tech' }),
} as unknown as ActionHost;
folderMenuShadowAction(menuHost, new CustomEvent('shadow-change', { detail: true }));
assert(menuHost.interestingShadow['f1'] === true, 'enabling Interesting sticks on');
assert(JSON.parse(mem.get('times-up:interesting-shadow') ?? '{}')['f1'] === true, 'enabling Interesting persists');
folderMenuShadowAction(menuHost, new CustomEvent('shadow-change', { detail: false }));
assert(!('f1' in menuHost.interestingShadow), 'disabling Interesting sticks off');
assert(!('f1' in JSON.parse(mem.get('times-up:interesting-shadow') ?? '{}')), 'disabling Interesting persists off');
folderMenuUnreadOnlyAction(menuHost, new CustomEvent('unread-only-change', { detail: false }));
assert(menuHost.hideReadByFolder['f1'] === false, 'hide-read off persists as false');

// ---- sign-out clearing drops every synced key ----
saveInterestingShadow({ f1: true });
clearSyncedSettings();
for (const key of [
    'times-up:interesting-shadow',
    'times-up:interesting-order',
    'times-up:interesting-strictness',
    'times-up:views-order',
    'times-up:feed-sort',
    'times-up:today-settings',
    'times-up:hide-read-by-folder',
    'times-up:ignored-folders',
]) {
    assert(!mem.has(key), `clearing removes ${key}`);
}
assert(loadInterestingShadow()['f1'] !== true, 'cleared shadow reads back empty');

// ---- the transport never throws; offline just warns and retries later ----
await pushSettingsNow();
assert(true, 'push without a session resolves instead of throwing');
await pullSettings();
assert(true, 'pull without a session resolves instead of throwing');

if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
else delete (globalThis as Record<string, unknown>)['localStorage'];
