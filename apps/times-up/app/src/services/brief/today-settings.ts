/**
 * Today view configuration. Stored as an exclusion list so a fresh install
 * starts with every folder included; unchecking a folder adds its id here.
 * New folders are automatically included, deleted ones are pruned when the
 * library loads and when settings are saved.
 */
import { getScopedItem, setScopedItem } from '../account-scope';
import { todayPerFolderForActiveBeat } from '../beats/beats';

export type TodayListView = 'medium' | 'detailed' | 'headline' | 'cards';

import { scheduleSettingsPush } from '../alerts/settings-push';

const THREE_PER_FOLDER = 3;
const FIVE_PER_FOLDER = 5;
const TEN_PER_FOLDER = 10;

export interface TodaySettings {
    excludedFolderIds: string[];
    perFolder: number;
    unreadOnly: boolean;
    listView: TodayListView;
    interestingFirst: boolean;
}

export const DEFAULT_PER_FOLDER = 5;
export const PER_FOLDER_OPTIONS = [THREE_PER_FOLDER, FIVE_PER_FOLDER, TEN_PER_FOLDER] as const;
export const TODAY_LIST_VIEWS = ['medium', 'detailed', 'headline', 'cards'] as const;

const STORAGE_KEY = 'times-up:today-settings';
export const TODAY_SETTINGS_KEY = STORAGE_KEY;
const MEDIUM_MIGRATION_KEY = 'times-up:today-medium-migrated';

export function defaultTodaySettings(): TodaySettings {
    return {
        excludedFolderIds: [],
        perFolder: DEFAULT_PER_FOLDER,
        unreadOnly: true,
        listView: 'medium',
        interestingFirst: false,
    };
}

function withBeatPerFolder(settings: TodaySettings): TodaySettings {
    const beatPerFolder = todayPerFolderForActiveBeat();
    if (beatPerFolder === undefined || !(PER_FOLDER_OPTIONS as readonly number[]).includes(beatPerFolder)) {
        return settings;
    }
    const tuned: TodaySettings =
        beatPerFolder === settings.perFolder ? settings : { ...settings, perFolder: beatPerFolder };
    return tuned;
}

export function loadTodaySettings(): TodaySettings {
    try {
        const raw = getScopedItem(STORAGE_KEY);
        const migrated = getScopedItem(MEDIUM_MIGRATION_KEY) === '1';
        setScopedItem(MEDIUM_MIGRATION_KEY, '1');
        if (!raw) return withBeatPerFolder(defaultTodaySettings());
        const parsed = JSON.parse(raw) as Partial<TodaySettings>;
        const storedView =
            typeof parsed.listView === 'string' && (TODAY_LIST_VIEWS as readonly string[]).includes(parsed.listView)
                ? (parsed.listView as TodayListView)
                : 'medium';
        const needsMigration = !migrated && storedView === 'detailed';
        const listView: TodayListView = needsMigration ? 'medium' : storedView;
        if (needsMigration) {
            setScopedItem(STORAGE_KEY, JSON.stringify({ ...parsed, listView }));
        }
        return withBeatPerFolder({
            excludedFolderIds: Array.isArray(parsed.excludedFolderIds)
                ? parsed.excludedFolderIds.filter((id): id is string => typeof id === 'string')
                : [],
            perFolder:
                typeof parsed.perFolder === 'number' &&
                (PER_FOLDER_OPTIONS as readonly number[]).includes(parsed.perFolder)
                    ? parsed.perFolder
                    : DEFAULT_PER_FOLDER,
            unreadOnly: true,
            // Readers who never chose another view get the new medium default.
            listView,
            interestingFirst: typeof parsed.interestingFirst === 'boolean' ? parsed.interestingFirst : false,
        });
    } catch {
        return withBeatPerFolder(defaultTodaySettings());
    }
}

export function saveTodaySettings(settings: TodaySettings): void {
    try {
        setScopedItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // storage unavailable; settings just won't persist
    }
    scheduleSettingsPush();
}

/**
 * Drop excluded ids that no longer exist as folders (deleted or imported
 * away), so settings never reference dead folders.
 */
export function pruneTodaySettings(settings: TodaySettings, existingFolderIds: string[]): TodaySettings {
    const valid = new Set(existingFolderIds);
    const excluded = settings.excludedFolderIds.filter((id) => valid.has(id));
    return excluded.length === settings.excludedFolderIds.length
        ? settings
        : { ...settings, excludedFolderIds: excluded };
}
