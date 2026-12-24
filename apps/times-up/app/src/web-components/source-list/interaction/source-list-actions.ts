import {
    deleteFeed,
    deleteFolder,
    refreshFeed,
    refreshFolder,
    removeSavedSearch,
    renameSavedSearch,
    reorderFolders,
    setFeedFolderMembership,
    setSavedSearchAlert,
    setSavedSearchAlertPush,
    syncAllFeeds,
} from '../../../packages/data/mutations';
import {
    activeBeat,
    createBeat,
    deleteBeat,
    renameBeat,
    setBeatInterestingStrictness,
    setBeatTodayPerFolder,
    switchBeat,
} from '../../../services/beats/beats';
import {
    orderedInterestingFolderIds,
    saveInterestingOrder,
    saveInterestingShadow,
    saveInterestingUnreadOnly,
} from '../../../services/interests/interesting-settings';
import { pruneTodaySettings, saveTodaySettings, type TodaySettings } from '../../../services/brief/today-settings';
import { DEFAULT_VIEWS_ORDER, saveViewsOrder } from '../../../services/views-order';
import type { Feed, FeedSort, Folder, SavedSearch } from '../../../packages/core/types';
import type { MenuHost } from './source-list-menus';
import {
    closeFeedListMenuAction,
    closeFolderMenuAction,
    closeMenuAction,
    closeSavedSearchMenuAction,
} from './source-list-menus';
import { saveAutoHide, saveCollapsed, saveFeedSort, saveHideReadByFolder } from '../render/source-list-settings';
import { saveSidebarSections } from '../render/source-list-sections';

/** Menu command state the sidebar actions read and update on the component. */
export interface ActionHost extends MenuHost {
    libraryData: { folders: Folder[]; feeds: Feed[]; savedSearches: SavedSearch[] };
    collapsed: Record<string, boolean>;
    feedSort: FeedSort;
    hideReadByFolder: Record<string, boolean>;
    ignoredFolders?: Record<string, boolean>;
    interestingShadow: Record<string, true>;
    interestingOrder: string[];
    interestingUnreadOnly: boolean;
    sidebarSections: Record<string, boolean>;
    viewsOrder?: string[];
    todaySettings: TodaySettings;
    toggleIgnored?(id: string): void;
    menuFeed(): Feed | undefined;
    folderMenuFolder(): Folder | undefined;
    savedSearchMenuSearch(): SavedSearch | undefined;
}

async function doRefresh(feed: Feed) {
    try {
        await refreshFeed(feed.id);
    } catch {
        // surfaced on the feed row's next sync attempt
    }
}

async function doDeleteFeed(feed: Feed) {
    if (confirm(`Delete ${feed.title}?`)) {
        await deleteFeed(feed.id);
    }
}

async function doDeleteFolderAction(host: ActionHost, folder: Folder) {
    if (confirm(`Delete folder ${folder.title}? Feeds will be removed from this folder.`)) {
        await deleteFolder(folder.id);
        if (folder.id in host.collapsed) {
            const { [folder.id]: _removed, ...rest } = host.collapsed;
            host.collapsed = rest;
            saveCollapsed(rest);
        }
    }
}

export function toggleFolderAction(host: { collapsed: Record<string, boolean> }, id: string): void {
    // Missing means collapsed by default; first toggle expands.
    const next = { ...host.collapsed, [id]: host.collapsed[id] !== false ? false : true };
    host.collapsed = next;
    saveCollapsed(next);
}

export function toggleAutoHideAction(host: { autoHide: boolean }): void {
    host.autoHide = !host.autoHide;
    saveAutoHide(host.autoHide);
}

export function hideChangeAction(host: ActionHost, e: Event): void {
    const { key, unreadOnly } = (e as CustomEvent<{ key: string; unreadOnly: boolean }>).detail;
    host.hideReadByFolder = { ...host.hideReadByFolder, [key]: unreadOnly };
    saveHideReadByFolder(host.hideReadByFolder);
}

export function folderMenuUnreadOnlyAction(host: ActionHost, e: Event): void {
    const folder = host.folderMenuFolder();
    if (!folder) return;
    hideChangeAction(
        host,
        new CustomEvent('folder-toggle', {
            detail: { key: folder.id, unreadOnly: (e as CustomEvent<boolean>).detail },
        }),
    );
}

export function sidebarSectionToggleAction(host: ActionHost, key: string, visible: boolean): void {
    const next = { ...host.sidebarSections };
    if (visible) delete next[key];
    else next[key] = false;
    host.sidebarSections = next;
    saveSidebarSections(next);
}

export function interestingUnreadOnlyAction(host: ActionHost, unreadOnly: boolean): void {
    host.interestingUnreadOnly = unreadOnly;
    saveInterestingUnreadOnly(unreadOnly);
}

export function interestingIncludeAction(host: ActionHost, folderId: string, enabled: boolean): void {
    const ordered = orderedInterestingFolderIds(
        host.interestingShadow,
        host.libraryData.folders,
        host.interestingOrder,
    );
    const next = { ...host.interestingShadow };
    let nextOrder = host.interestingOrder;
    if (enabled) {
        next[folderId] = true;
        nextOrder = ordered.includes(folderId) ? ordered : [...ordered, folderId];
    } else {
        delete next[folderId];
        nextOrder = ordered.filter((id) => id !== folderId);
    }
    host.interestingShadow = next;
    host.interestingOrder = nextOrder;
    saveInterestingShadow(next);
    saveInterestingOrder(nextOrder);
}

export function feedSortChangeAction(host: ActionHost, e: Event): void {
    host.feedSort = (e as CustomEvent<FeedSort>).detail;
    saveFeedSort(host.feedSort);
}

export async function menuRefreshAction(host: ActionHost): Promise<void> {
    const feed = host.menuFeed();
    closeMenuAction(host);
    if (feed) await doRefresh(feed);
    window.dispatchEvent(new CustomEvent('feeds-refreshed'));
}

export async function menuDeleteAction(host: ActionHost): Promise<void> {
    const feed = host.menuFeed();
    if (feed) await doDeleteFeed(feed);
    closeMenuAction(host);
}

export function menuFoldersChangeAction(host: ActionHost, e: Event): void {
    const feed = host.menuFeed();
    if (feed) {
        void setFeedFolderMembership(feed.id, (e as CustomEvent<string[]>).detail);
    }
}

export async function folderMenuDeleteAction(host: ActionHost): Promise<void> {
    const folder = host.folderMenuFolder();
    if (folder) await doDeleteFolderAction(host, folder);
    closeFolderMenuAction(host);
}

export function folderMenuIgnoreAction(host: ActionHost): void {
    const folder = host.folderMenuFolder();
    if (folder) host.toggleIgnored?.(folder.id);
    closeFolderMenuAction(host);
}

export async function folderMenuRefreshAction(host: ActionHost): Promise<void> {
    const folder = host.folderMenuFolder();
    if (folder) await refreshFolder(folder.id);
    closeFolderMenuAction(host);
}

export async function sortFoldersAction(host: ActionHost): Promise<void> {
    const folders = host.libraryData.folders;
    if (folders.length < 2) return;
    if (
        confirm(
            'Sort folders alphabetically? This replaces your current folder order. You can drag folders to reorder them afterward.',
        )
    ) {
        const ids = [...folders]
            .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }))
            .map((f) => f.id);
        await reorderFolders(ids);
        closeFeedListMenuAction(host);
    }
}

export async function refreshAllAction(host: ActionHost): Promise<void> {
    closeFeedListMenuAction(host);
    await syncAllFeeds();
    window.dispatchEvent(new CustomEvent('feeds-refreshed'));
}

/** Restore the shipped sidebar order for views and Interesting rows. */
export function resetSidebarOrderAction(host: ActionHost): void {
    closeFeedListMenuAction(host);
    host.viewsOrder = [...DEFAULT_VIEWS_ORDER];
    saveViewsOrder(host.viewsOrder);
    host.interestingOrder = [];
    saveInterestingOrder([]);
}

export function todaySettingsChangeAction(host: ActionHost, e: Event): void {
    const next = (e as CustomEvent<TodaySettings>).detail;
    host.todaySettings = pruneTodaySettings(
        next,
        host.libraryData.folders.map((f) => f.id),
    );
    saveTodaySettings(host.todaySettings);
    window.dispatchEvent(new CustomEvent('today-settings-changed'));
}

export async function savedSearchMenuRenameAction(host: ActionHost): Promise<void> {
    const search = host.savedSearchMenuSearch();
    closeSavedSearchMenuAction(host);
    if (!search) return;
    const title = window.prompt('Rename saved search', search.title)?.trim();
    if (!title || title === search.title) return;
    await renameSavedSearch(search.id, title);
}

export async function savedSearchMenuToggleAlertAction(host: ActionHost): Promise<void> {
    const search = host.savedSearchMenuSearch();
    closeSavedSearchMenuAction(host);
    if (!search) return;
    await setSavedSearchAlert(search.id, !search.alert);
}

export async function savedSearchMenuToggleAlertPushAction(host: ActionHost): Promise<void> {
    const search = host.savedSearchMenuSearch();
    closeSavedSearchMenuAction(host);
    if (!search) return;
    await setSavedSearchAlertPush(search.id, search.alertPush === false);
}

export async function savedSearchMenuDeleteAction(host: ActionHost): Promise<void> {
    const search = host.savedSearchMenuSearch();
    closeSavedSearchMenuAction(host);
    if (!search) return;
    if (confirm(`Delete saved search "${search.title}"?`)) {
        await removeSavedSearch(search.id);
    }
}

/** Beat workspace actions: prompt-driven CRUD over the synced beat definitions. */
export function createBeatAction(host: ActionHost): void {
    const name = window.prompt('Beat name')?.trim();
    if (!name) return;
    const beat = createBeat(
        name,
        host.libraryData.folders.map((folder) => folder.id),
    );
    switchBeat(beat.id);
}

export function selectBeatAction(id: string | null): void {
    switchBeat(id);
}

export function renameBeatAction(): void {
    const beat = activeBeat();
    if (!beat) return;
    const name = window.prompt('Rename beat', beat.name)?.trim();
    if (name) renameBeat(beat.id, name);
}

export function deleteBeatAction(): void {
    const beat = activeBeat();
    if (!beat) return;
    if (window.confirm(`Delete beat "${beat.name}"?`)) deleteBeat(beat.id);
}

export function beatTodayPerFolderAction(perFolder: number | undefined): void {
    const beat = activeBeat();
    if (beat) setBeatTodayPerFolder(beat.id, perFolder);
}

export function beatStrictnessAction(strictness: number | undefined): void {
    const beat = activeBeat();
    if (beat) setBeatInterestingStrictness(beat.id, strictness);
}
