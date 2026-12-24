import type { Feed, Folder, SavedSearch } from '../../../packages/core/types';
import { orderedInterestingFolderIds } from '../../../services/interests/interesting-settings';
import { DEFAULT_VIEWS_ORDER } from '../../../services/views-order';
import { SIDEBAR_SECTIONS, sectionVisible } from './source-list-sections';

/** Row visibility lives in the synced sidebar-sections map; absent means shown. */
export interface SidebarRowVisibilityHost {
    sidebarSections?: Record<string, boolean> | undefined;
}

export interface SidebarRowOptionsHost extends SidebarRowVisibilityHost {
    viewsOrder?: string[] | undefined;
    libraryData: { folders: Folder[]; feeds: Feed[]; savedSearches: SavedSearch[] };
    interestingShadow: Record<string, true>;
    interestingOrder: string[];
}

export interface SidebarRowOption {
    key: string;
    label: string;
    visible: boolean;
    group: string;
}

const VIEW_LABELS: Record<string, string> = {
    all: 'All',
    today: 'Today',
    alerts: 'Alerts',
    frontpage: 'Front Page',
    brief: 'Daily Brief',
    focus: 'Focus session',
    saved: 'Saved for later',
    listen: 'Listen queue',
    notes: 'Notes',
    backgrounder: 'Catch me up',
    boards: 'Boards',
    explore: 'Explore',
    entities: 'Entities',
    coverage: 'Coverage',
    ask: 'Ask your feeds',
};

const VIEWS_GROUP = 'Views';
const SECTIONS_GROUP = 'Sections';
const FOLDERS_GROUP = 'Folders';
const FEEDS_GROUP = 'Feeds';
const SAVED_SEARCHES_GROUP = 'Saved searches';
const INTERESTING_FOLDERS_GROUP = 'Interesting folders';

export function folderRowKey(id: string): string {
    return `folder:${id}`;
}

export function feedRowKey(id: string): string {
    return `feed:${id}`;
}

export function savedSearchRowKey(id: string): string {
    return `saved-search:${id}`;
}

export function interestingFolderRowKey(id: string): string {
    return `interesting-folder:${id}`;
}

export function visibleFolders(host: SidebarRowVisibilityHost, folders: Folder[]): Folder[] {
    const visible = folders.filter((folder) => sectionVisible(host.sidebarSections, folderRowKey(folder.id)));
    return visible;
}

export function visibleFeeds(host: SidebarRowVisibilityHost, feeds: Feed[]): Feed[] {
    const visible = feeds.filter((feed) => sectionVisible(host.sidebarSections, feedRowKey(feed.id)));
    return visible;
}

export function visibleSavedSearches(host: SidebarRowVisibilityHost, searches: SavedSearch[]): SavedSearch[] {
    const visible = searches.filter((search) => sectionVisible(host.sidebarSections, savedSearchRowKey(search.id)));
    return visible;
}

function rowOption(
    map: Record<string, boolean> | undefined,
    key: string,
    label: string,
    group: string,
): SidebarRowOption {
    return { key, label, visible: sectionVisible(map, key), group };
}

function viewOptions(host: SidebarRowOptionsHost): SidebarRowOption[] {
    const order = host.viewsOrder ?? DEFAULT_VIEWS_ORDER;
    const rows: SidebarRowOption[] = [];
    for (const key of order) {
        const label = VIEW_LABELS[key];
        if (label === undefined) continue;
        rows.push(rowOption(host.sidebarSections, key, label, VIEWS_GROUP));
    }
    return rows;
}

function sectionOptions(host: SidebarRowOptionsHost): SidebarRowOption[] {
    const rows: SidebarRowOption[] = [];
    for (const section of SIDEBAR_SECTIONS) {
        rows.push(rowOption(host.sidebarSections, section.key, section.label, SECTIONS_GROUP));
    }
    return rows;
}

function folderOptions(host: SidebarRowOptionsHost): SidebarRowOption[] {
    const rows: SidebarRowOption[] = [];
    for (const folder of host.libraryData.folders) {
        rows.push(rowOption(host.sidebarSections, folderRowKey(folder.id), folder.title, FOLDERS_GROUP));
    }
    return rows;
}

function feedOptions(host: SidebarRowOptionsHost): SidebarRowOption[] {
    const rows: SidebarRowOption[] = [];
    for (const feed of host.libraryData.feeds) {
        rows.push(rowOption(host.sidebarSections, feedRowKey(feed.id), feed.title, FEEDS_GROUP));
    }
    return rows;
}

function savedSearchOptions(host: SidebarRowOptionsHost): SidebarRowOption[] {
    const rows: SidebarRowOption[] = [];
    for (const search of host.libraryData.savedSearches) {
        rows.push(rowOption(host.sidebarSections, savedSearchRowKey(search.id), search.title, SAVED_SEARCHES_GROUP));
    }
    return rows;
}

function interestingFolderOptions(host: SidebarRowOptionsHost): SidebarRowOption[] {
    const ids = orderedInterestingFolderIds(host.interestingShadow, host.libraryData.folders, host.interestingOrder);
    const byId = new Map(host.libraryData.folders.map((folder) => [folder.id, folder] as const));
    const rows: SidebarRowOption[] = [];
    for (const id of ids) {
        const folder = byId.get(id);
        if (!folder) continue;
        rows.push(
            rowOption(
                host.sidebarSections,
                interestingFolderRowKey(id),
                `Interesting in ${folder.title}`,
                INTERESTING_FOLDERS_GROUP,
            ),
        );
    }
    return rows;
}

/** Every sidebar row, grouped for the feed-list options popover. */
export function sidebarRowOptions(host: SidebarRowOptionsHost): SidebarRowOption[] {
    const rows = [
        ...viewOptions(host),
        ...sectionOptions(host),
        ...folderOptions(host),
        ...feedOptions(host),
        ...savedSearchOptions(host),
        ...interestingFolderOptions(host),
    ];
    return rows;
}
