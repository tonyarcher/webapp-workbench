/**
 * Pure pruning for account-synced settings. Every entity-scoped setting drops
 * ids for folders, feeds, saved searches, or boards that no longer exist, so a
 * deleted row cannot leave dead keys syncing between devices.
 */
import { BEST_OF_INTERESTING_ID } from '../../../web-components/article-list/view/article-list-view-scope';
import type { ViewSettings } from '../../../web-components/article-list/view/article-list-settings';
import type { TodaySettings } from '../../brief/today-settings';
import type { ReadingDepthSettings } from '../../content/reading-depth';
import type { BeatSettings } from '../../beats/beats';

export interface PruneSnapshot {
    shadow: Record<string, true>;
    order: string[];
    strictness: Record<string, number>;
    today: TodaySettings;
    hideRead: Record<string, boolean>;
    ignored: Record<string, boolean>;
    readingDepth: ReadingDepthSettings;
    beats: BeatSettings;
    viewSettings: Record<string, ViewSettings>;
    sidebarSections: Record<string, boolean>;
}

export interface RemovedEntityIds {
    folderIds?: Iterable<string>;
    feedIds?: Iterable<string>;
    savedSearchIds?: Iterable<string>;
    boardIds?: Iterable<string>;
}

export interface PruneLibraryIds {
    folderIds: ReadonlySet<string>;
    feedIds: ReadonlySet<string>;
    savedSearchIds: ReadonlySet<string>;
}

export interface PrunedSettings {
    'interesting-shadow'?: Record<string, true>;
    'interesting-order'?: string[];
    'interesting-strictness'?: Record<string, number>;
    'today-settings'?: TodaySettings;
    'hide-read-by-folder'?: Record<string, boolean>;
    'ignored-folders'?: Record<string, boolean>;
    'reading-depth'?: ReadingDepthSettings;
    beats?: BeatSettings;
    'view-settings'?: Record<string, ViewSettings>;
    'sidebar-sections'?: Record<string, boolean>;
}

export type ViewSettingsSyncPatch = Record<string, Record<string, unknown> | null>;

export interface DeadEntityIds {
    folders: Set<string>;
    feeds: Set<string>;
    savedSearches: Set<string>;
    boards: Set<string>;
}

function deadFromRemoved(removed: RemovedEntityIds): DeadEntityIds {
    const result: DeadEntityIds = {
        folders: new Set(removed.folderIds ?? []),
        feeds: new Set(removed.feedIds ?? []),
        savedSearches: new Set(removed.savedSearchIds ?? []),
        boards: new Set(removed.boardIds ?? []),
    };
    return result;
}

function keysWithPrefix(keys: Iterable<string>, prefixes: readonly string[]): string[] {
    const result: string[] = [];
    for (const key of keys) {
        for (const prefix of prefixes) {
            if (key.startsWith(prefix)) {
                result.push(key.slice(prefix.length));
                break;
            }
        }
    }
    return result;
}

function notIn(ids: Iterable<string>, live: ReadonlySet<string>): Set<string> {
    const dead = new Set<string>();
    for (const id of ids) {
        if (!live.has(id)) dead.add(id);
    }
    return dead;
}

/** Referenced entity ids that the full library no longer contains. */
export function deadIdsFromLibrary(snapshot: PruneSnapshot, library: PruneLibraryIds): DeadEntityIds {
    const folderIds = new Set<string>();
    for (const id of Object.keys(snapshot.shadow)) folderIds.add(id);
    for (const id of snapshot.order) folderIds.add(id);
    for (const id of Object.keys(snapshot.strictness)) folderIds.add(id);
    for (const id of snapshot.today.excludedFolderIds) folderIds.add(id);
    for (const id of Object.keys(snapshot.hideRead)) folderIds.add(id);
    for (const id of Object.keys(snapshot.ignored)) folderIds.add(id);
    for (const id of Object.keys(snapshot.readingDepth.folders)) folderIds.add(id);
    for (const beat of snapshot.beats.beats) {
        for (const id of beat.folderIds) folderIds.add(id);
    }
    for (const id of keysWithPrefix(Object.keys(snapshot.viewSettings), ['folder:', 'interesting:'])) {
        if (id !== BEST_OF_INTERESTING_ID) folderIds.add(id);
    }
    for (const id of keysWithPrefix(Object.keys(snapshot.sidebarSections), ['folder:', 'interesting-folder:'])) {
        if (id !== BEST_OF_INTERESTING_ID) folderIds.add(id);
    }

    const feedIds = new Set<string>();
    for (const key of Object.keys(snapshot.viewSettings)) {
        if (key.startsWith('feed:')) feedIds.add(key.slice('feed:'.length));
    }
    for (const key of Object.keys(snapshot.sidebarSections)) {
        if (key.startsWith('feed:')) feedIds.add(key.slice('feed:'.length));
    }

    const savedSearchIds = new Set<string>();
    for (const key of Object.keys(snapshot.viewSettings)) {
        if (key.startsWith('saved-search:')) savedSearchIds.add(key.slice('saved-search:'.length));
    }
    for (const key of Object.keys(snapshot.sidebarSections)) {
        if (key.startsWith('saved-search:')) savedSearchIds.add(key.slice('saved-search:'.length));
    }

    const result: DeadEntityIds = {
        folders: notIn(folderIds, library.folderIds),
        feeds: notIn(feedIds, library.feedIds),
        savedSearches: notIn(savedSearchIds, library.savedSearchIds),
        boards: new Set(),
    };
    return result;
}

function viewKeyDead(key: string, dead: DeadEntityIds): boolean {
    const separator = key.indexOf(':');
    if (separator < 0) return false;
    const kind = key.slice(0, separator);
    const id = key.slice(separator + 1);
    if (kind === 'folder') return dead.folders.has(id);
    // Best of Interesting is a synthetic view, never a folder row.
    if (kind === 'interesting') return id !== BEST_OF_INTERESTING_ID && dead.folders.has(id);
    if (kind === 'feed') return dead.feeds.has(id);
    if (kind === 'saved-search') return dead.savedSearches.has(id);
    return false;
}

function sidebarKeyDead(key: string, dead: DeadEntityIds): boolean {
    const separator = key.indexOf(':');
    if (separator < 0) return false;
    const kind = key.slice(0, separator);
    const id = key.slice(separator + 1);
    if (kind === 'folder') return dead.folders.has(id);
    if (kind === 'interesting-folder') return id !== BEST_OF_INTERESTING_ID && dead.folders.has(id);
    if (kind === 'feed') return dead.feeds.has(id);
    if (kind === 'saved-search') return dead.savedSearches.has(id);
    return false;
}

function pruneBooleanMap(map: Record<string, boolean>, dead: Set<string>): Record<string, boolean> | undefined {
    if (dead.size === 0) return undefined;
    let changed = false;
    const next: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(map)) {
        if (dead.has(key)) changed = true;
        else next[key] = value;
    }
    return changed ? next : undefined;
}

function pruneBeats(settings: BeatSettings, dead: DeadEntityIds): BeatSettings | undefined {
    if (dead.folders.size === 0 && dead.boards.size === 0) return undefined;
    let changed = false;
    const beats = settings.beats.map((beat) => {
        const folderIds = beat.folderIds.filter((id) => !dead.folders.has(id));
        const boardIds = beat.boardIds.filter((id) => !dead.boards.has(id));
        if (folderIds.length === beat.folderIds.length && boardIds.length === beat.boardIds.length) return beat;
        changed = true;
        return { ...beat, folderIds, boardIds };
    });
    if (!changed) return undefined;
    return { beats, activeBeatId: settings.activeBeatId };
}

/**
 * Drop every setting entry whose entity id is in `dead`. Unchanged keys are
 * omitted from the result so callers only write and push what moved.
 */
export function pruneSettingsSnapshot(snapshot: PruneSnapshot, dead: DeadEntityIds): PrunedSettings {
    const result: PrunedSettings = {};

    if (dead.folders.size) {
        const shadow: Record<string, true> = {};
        let shadowChanged = false;
        for (const [key, value] of Object.entries(snapshot.shadow)) {
            if (dead.folders.has(key)) shadowChanged = true;
            else shadow[key] = value;
        }
        if (shadowChanged) result['interesting-shadow'] = shadow;

        const order = snapshot.order.filter((id) => !dead.folders.has(id));
        if (order.length !== snapshot.order.length) result['interesting-order'] = order;

        const strictness: Record<string, number> = {};
        let strictnessChanged = false;
        for (const [key, value] of Object.entries(snapshot.strictness)) {
            if (dead.folders.has(key)) strictnessChanged = true;
            else strictness[key] = value;
        }
        if (strictnessChanged) result['interesting-strictness'] = strictness;

        const excludedFolderIds = snapshot.today.excludedFolderIds.filter((id) => !dead.folders.has(id));
        if (excludedFolderIds.length !== snapshot.today.excludedFolderIds.length) {
            result['today-settings'] = { ...snapshot.today, excludedFolderIds };
        }
    }

    const hideRead = pruneBooleanMap(snapshot.hideRead, dead.folders);
    if (hideRead) result['hide-read-by-folder'] = hideRead;
    const ignored = pruneBooleanMap(snapshot.ignored, dead.folders);
    if (ignored) result['ignored-folders'] = ignored;

    if (dead.folders.size) {
        const folders: ReadingDepthSettings['folders'] = {};
        let depthChanged = false;
        for (const [key, value] of Object.entries(snapshot.readingDepth.folders)) {
            if (dead.folders.has(key)) depthChanged = true;
            else folders[key] = value;
        }
        if (depthChanged) {
            result['reading-depth'] = { default: snapshot.readingDepth.default, folders };
        }
    }

    const beats = pruneBeats(snapshot.beats, dead);
    if (beats) result.beats = beats;

    const viewSettings: Record<string, ViewSettings> = {};
    let viewsChanged = false;
    for (const [key, value] of Object.entries(snapshot.viewSettings)) {
        if (viewKeyDead(key, dead)) viewsChanged = true;
        else viewSettings[key] = value;
    }
    if (viewsChanged) result['view-settings'] = viewSettings;

    const sidebarSections: Record<string, boolean> = {};
    let sidebarChanged = false;
    for (const [key, value] of Object.entries(snapshot.sidebarSections)) {
        if (sidebarKeyDead(key, dead)) sidebarChanged = true;
        else sidebarSections[key] = value;
    }
    if (sidebarChanged) result['sidebar-sections'] = sidebarSections;

    return result;
}

export function pruneSettingsForRemovedIds(snapshot: PruneSnapshot, removed: RemovedEntityIds): PrunedSettings {
    return pruneSettingsSnapshot(snapshot, deadFromRemoved(removed));
}

export function pruneSettingsForLibraryIds(snapshot: PruneSnapshot, library: PruneLibraryIds): PrunedSettings {
    return pruneSettingsSnapshot(snapshot, deadIdsFromLibrary(snapshot, library));
}

/** Server patch that keeps local view rows and nulls rows deleted locally. */
export function viewSettingsSyncPatch(
    local: Record<string, unknown>,
    deletedKeys: Iterable<string>,
): ViewSettingsSyncPatch {
    const patch: ViewSettingsSyncPatch = {};
    for (const [key, value] of Object.entries(local)) {
        patch[key] = value as Record<string, unknown>;
    }
    for (const key of deletedKeys) {
        if (!(key in local)) patch[key] = null;
    }
    return patch;
}
