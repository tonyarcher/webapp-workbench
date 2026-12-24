/**
 * Runtime wiring for synced-settings pruning. Saves through the normal
 * settings savers, which queue the whole-tree push, and announces the change
 * so open views re-read what moved.
 */
import {
    loadInterestingOrder,
    loadInterestingShadow,
    loadInterestingStrictnessMap,
    saveInterestingOrder,
    saveInterestingShadow,
    saveInterestingStrictnessMap,
} from '../../interests/interesting-settings';
import { loadTodaySettings, saveTodaySettings } from '../../brief/today-settings';
import {
    loadHideReadByFolder,
    loadIgnoredFolders,
    saveHideReadByFolder,
    saveIgnoredFolders,
} from '../../../web-components/source-list/render/source-list-settings';
import {
    loadSidebarSections,
    saveSidebarSections,
} from '../../../web-components/source-list/render/source-list-sections';
import { readViewSettings, saveViewSettingsMap } from '../../../web-components/article-list/view/article-list-settings';
import { loadReadingDepthSettings, saveReadingDepthSettings } from '../../content/reading-depth';
import { loadBeatSettings, saveBeatSettings } from '../../beats/beats';
import { rememberDeletedViewKeys } from './view-setting-deletions';
import {
    pruneSettingsForLibraryIds,
    pruneSettingsForRemovedIds,
    type PruneLibraryIds,
    type PruneSnapshot,
    type PrunedSettings,
    type RemovedEntityIds,
} from './settings-prune';

interface LibraryIdsSource {
    folders?: Array<{ id: string }> | undefined;
    feeds?: Array<{ id: string }> | undefined;
    savedSearches?: Array<{ id: string }> | undefined;
}

let lastCompleteLibrary: PruneLibraryIds | null = null;

export function resetSettingsPruneLibrary(): void {
    lastCompleteLibrary = null;
}

function loadSnapshot(): PruneSnapshot {
    const snapshot: PruneSnapshot = {
        shadow: loadInterestingShadow(),
        order: loadInterestingOrder(),
        strictness: loadInterestingStrictnessMap(),
        today: loadTodaySettings(),
        hideRead: loadHideReadByFolder(),
        ignored: loadIgnoredFolders(),
        readingDepth: loadReadingDepthSettings(),
        beats: loadBeatSettings(),
        viewSettings: readViewSettings(),
        sidebarSections: loadSidebarSections(),
    };
    return snapshot;
}

function savePrunedSettings(pruned: PrunedSettings): string[] {
    const saved: string[] = [];
    const shadow = pruned['interesting-shadow'];
    if (shadow) {
        saveInterestingShadow(shadow);
        saved.push('interesting-shadow');
    }
    const order = pruned['interesting-order'];
    if (order) {
        saveInterestingOrder(order);
        saved.push('interesting-order');
    }
    const strictness = pruned['interesting-strictness'];
    if (strictness) {
        saveInterestingStrictnessMap(strictness);
        saved.push('interesting-strictness');
    }
    const today = pruned['today-settings'];
    if (today) {
        saveTodaySettings(today);
        saved.push('today-settings');
    }
    const hideRead = pruned['hide-read-by-folder'];
    if (hideRead) {
        saveHideReadByFolder(hideRead);
        saved.push('hide-read-by-folder');
    }
    const ignored = pruned['ignored-folders'];
    if (ignored) {
        saveIgnoredFolders(ignored);
        saved.push('ignored-folders');
    }
    const readingDepth = pruned['reading-depth'];
    if (readingDepth) {
        saveReadingDepthSettings(readingDepth);
        saved.push('reading-depth');
    }
    const beats = pruned.beats;
    if (beats) {
        saveBeatSettings(beats);
        saved.push('beats');
    }
    const viewSettings = pruned['view-settings'];
    if (viewSettings) {
        saveViewSettingsMap(viewSettings);
        saved.push('view-settings');
    }
    const sidebarSections = pruned['sidebar-sections'];
    if (sidebarSections) {
        saveSidebarSections(sidebarSections);
        saved.push('sidebar-sections');
    }
    return saved;
}

function announceSaved(saved: string[]): void {
    if (!saved.length || typeof window === 'undefined') return;
    if (saved.includes('today-settings')) window.dispatchEvent(new CustomEvent('today-settings-changed'));
    if (saved.includes('view-settings')) window.dispatchEvent(new CustomEvent('view-settings-changed'));
    window.dispatchEvent(new CustomEvent('settings-synced'));
}

function pruneAndSave(compute: (snapshot: PruneSnapshot) => PrunedSettings): boolean {
    try {
        const snapshot = loadSnapshot();
        const pruned = compute(snapshot);
        const viewSettings = pruned['view-settings'];
        if (viewSettings) {
            const removed = Object.keys(snapshot.viewSettings).filter((key) => !(key in viewSettings));
            rememberDeletedViewKeys(removed);
        }
        const saved = savePrunedSettings(pruned);
        announceSaved(saved);
        return saved.length > 0;
    } catch (err) {
        // Local cleanup must never turn a successful server delete or a library
        // load into a failure; the next prune retries the leftover ids.
        console.warn('settings prune failed', err);
        return false;
    }
}

/** Prune settings against the complete library that just loaded. */
export function pruneSettingsAgainstLibrary(library: LibraryIdsSource): boolean {
    const folders = library.folders;
    const feeds = library.feeds;
    const savedSearches = library.savedSearches;
    if (!Array.isArray(folders) || !Array.isArray(feeds) || !Array.isArray(savedSearches)) return false;
    const ids: PruneLibraryIds = {
        folderIds: new Set(folders.map((folder) => folder.id)),
        feedIds: new Set(feeds.map((feed) => feed.id)),
        savedSearchIds: new Set(savedSearches.map((search) => search.id)),
    };
    lastCompleteLibrary = ids;
    return pruneAndSave((snapshot) => pruneSettingsForLibraryIds(snapshot, ids));
}

/** Reconcile a pull against the last complete library, when one is known. */
export function pruneSettingsAgainstLastLibrary(): boolean {
    const ids = lastCompleteLibrary;
    if (!ids) return false;
    return pruneAndSave((snapshot) => pruneSettingsForLibraryIds(snapshot, ids));
}

/** Prune settings for entities a successful delete just removed. */
export function pruneSettingsForRemoved(removed: RemovedEntityIds): boolean {
    return pruneAndSave((snapshot) => pruneSettingsForRemovedIds(snapshot, removed));
}
