import { apiFetch } from '../api/api-client';
import { viewSettingsApi } from '../api';
import {
    DEFAULT_VIEW_SETTINGS_KEY,
    VIEW_SETTINGS_KEY,
    normalizeViewSettings,
    readDefaultViewSettings,
    readViewSettings,
    saveDefaultViewSettings,
    saveViewSettingsMap,
    type ViewSettings,
} from '../../web-components/article-list/view/article-list-settings';
import {
    SIDEBAR_SECTIONS_KEY,
    loadSidebarSections,
    saveSidebarSections,
} from '../../web-components/source-list/render/source-list-sections';
import {
    clearSettingsDirtyMarker,
    hasPendingSettingsPush,
    hasUnsyncedSettingsChange,
    markSettingsSynced,
    settingsGeneration,
    withSettingsPushSuppressed,
} from '../alerts/settings-push';
import {
    FEED_SORT_KEY,
    HIDE_READ_KEY,
    IGNORED_KEY,
    loadFeedSort,
    loadHideReadByFolder,
    loadIgnoredFolders,
    saveFeedSort,
    saveHideReadByFolder,
    saveIgnoredFolders,
} from '../../web-components/source-list/render/source-list-settings';
import {
    ORDER_KEY as INTERESTING_ORDER_KEY,
    SHADOW_KEY as INTERESTING_SHADOW_KEY,
    STRICTNESS_KEY as INTERESTING_STRICTNESS_KEY,
    loadInterestingOrder,
    loadInterestingShadow,
    loadInterestingStrictnessMap,
    loadInterestingUnreadOnly,
    saveInterestingOrder,
    saveInterestingShadow,
    saveInterestingStrictnessMap,
    saveInterestingUnreadOnly,
} from '../interests/interesting-settings';
import {
    DEFAULT_PER_FOLDER,
    TODAY_SETTINGS_KEY,
    loadTodaySettings,
    saveTodaySettings,
    type TodaySettings,
} from '../brief/today-settings';
import { VIEWS_ORDER_KEY, loadViewsOrder, saveViewsOrder } from '../views-order';
import { BEATS_KEY, loadBeatSettings, parseBeatSettings, saveBeatSettings } from '../beats/beats';
import { loadQuietHours, localTimeZone, parseQuietHours, saveQuietHours } from '../alerts/quiet-hours';
import {
    BRIEFING_SCHEDULE_KEY,
    loadBriefingSchedule,
    parseBriefingSchedule,
    saveBriefingSchedule,
} from '../brief/briefing-schedule';
import { NOTIFICATIONS_ENABLED_KEY, loadNotificationsEnabled, saveNotificationsEnabled } from '../alerts/notifications';
import {
    READING_DEPTH_KEY,
    loadReadingDepthSettings,
    parseReadingDepthSettings,
    saveReadingDepthSettings,
} from '../content/reading-depth';
import { viewSettingsSyncPatch } from './settings/settings-prune';
import { pruneSettingsAgainstLastLibrary, resetSettingsPruneLibrary } from './settings/settings-prune-sync';
import { clearDeletedViewKeys, forgetDeletedViewKeys, loadDeletedViewKeys } from './settings/view-setting-deletions';

/**
 * Account-owned UI settings, synced across a reader's devices Feedly-style:
 * the server is the meeting point, localStorage the fast cache. Reads go
 * through the existing loaders (which coerce garbage to defaults); writes go
 * through the existing savers (which push on a debounce via settings-push).
 * Last write wins. Device chrome (width, auto-hide, collapsed folders) stays
 * local on purpose — a phone and a desktop do not share a layout.
 */
export const SYNCED_SETTING_KEYS: string[] = [
    'interesting-shadow',
    'interesting-order',
    'interesting-strictness',
    'interesting-unread-only',
    'view-settings',
    'default-view-settings',
    'sidebar-sections',
    'views-order',
    'feed-sort',
    'today-settings',
    'hide-read-by-folder',
    'ignored-folders',
    'quiet-hours',
    'reading-depth',
    'notifications-enabled',
    'briefing-schedule',
    'beats',
];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] | null {
    if (!Array.isArray(value)) return null;
    const out: string[] = [];
    for (const entry of value) {
        if (typeof entry !== 'string') return null;
        out.push(entry);
    }
    return out;
}

function booleanMap(value: unknown): Record<string, boolean> | null {
    if (!isRecord(value)) return null;
    const out: Record<string, boolean> = {};
    for (const [key, entry] of Object.entries(value)) {
        if (typeof entry !== 'boolean') return null;
        out[key] = entry;
    }
    return out;
}

function quietHoursForSync(): Record<string, unknown> {
    const quiet = loadQuietHours();
    return {
        enabled: quiet.enabled,
        startMinute: quiet.startMinute,
        endMinute: quiet.endMinute,
        timeZone: quiet.timeZone || localTimeZone(),
    };
}

/** The current local values for every synced key. */
export function collectSyncedSettings(): Record<string, unknown> {
    return {
        'interesting-shadow': loadInterestingShadow(),
        'interesting-order': loadInterestingOrder(),
        'interesting-strictness': loadInterestingStrictnessMap(),
        'interesting-unread-only': loadInterestingUnreadOnly(),
        'view-settings': readViewSettings(),
        'default-view-settings': readDefaultViewSettings(),
        'sidebar-sections': loadSidebarSections(),
        'views-order': loadViewsOrder(),
        'feed-sort': loadFeedSort(),
        'today-settings': loadTodaySettings(),
        'hide-read-by-folder': loadHideReadByFolder(),
        'ignored-folders': loadIgnoredFolders(),
        'quiet-hours': quietHoursForSync(),
        'reading-depth': loadReadingDepthSettings(),
        'notifications-enabled': loadNotificationsEnabled(),
        'briefing-schedule': loadBriefingSchedule(),
        beats: loadBeatSettings(),
    };
}

/**
 * Apply a server map through the normal savers and report the keys applied.
 * Unknown keys and wrong-shaped values are ignored, never written.
 */
export function applySyncedSettings(map: unknown): string[] {
    if (!isRecord(map)) return [];
    const applied: string[] = [];
    const shadow = map['interesting-shadow'];
    if (isRecord(shadow)) {
        const next: Record<string, true> = {};
        for (const [key, entry] of Object.entries(shadow)) {
            if (entry === true) next[key] = true;
        }
        saveInterestingShadow(next);
        applied.push('interesting-shadow');
    }
    const order = stringArray(map['interesting-order']);
    if (order !== null) {
        saveInterestingOrder(order);
        applied.push('interesting-order');
    }
    const strictness = map['interesting-strictness'];
    if (isRecord(strictness)) {
        const next: Record<string, number> = {};
        for (const [key, entry] of Object.entries(strictness)) {
            if (typeof entry === 'number' && Number.isFinite(entry)) next[key] = entry;
        }
        saveInterestingStrictnessMap(next);
        applied.push('interesting-strictness');
    }
    const unreadOnly = map['interesting-unread-only'];
    if (typeof unreadOnly === 'boolean') {
        saveInterestingUnreadOnly(unreadOnly);
        applied.push('interesting-unread-only');
    }
    const viewSettings = map['view-settings'];
    if (isRecord(viewSettings)) {
        const next: Record<string, ViewSettings> = {};
        for (const [key, entry] of Object.entries(viewSettings)) {
            if (isRecord(entry)) next[key] = normalizeViewSettings(entry);
        }
        saveViewSettingsMap(next);
        applied.push('view-settings');
    }
    const defaultView = map['default-view-settings'];
    if (isRecord(defaultView)) {
        saveDefaultViewSettings(normalizeViewSettings(defaultView));
        applied.push('default-view-settings');
    }
    const sidebarSections = map['sidebar-sections'];
    if (isRecord(sidebarSections)) {
        const next: Record<string, boolean> = {};
        for (const [key, entry] of Object.entries(sidebarSections)) {
            if (typeof entry === 'boolean') next[key] = entry;
        }
        saveSidebarSections(next);
        applied.push('sidebar-sections');
    }
    const views = stringArray(map['views-order']);
    if (views !== null) {
        saveViewsOrder(views);
        applied.push('views-order');
    }
    const sort = map['feed-sort'];
    if (sort === 'alpha' || sort === 'unread') {
        saveFeedSort(sort);
        applied.push('feed-sort');
    }
    const today = map['today-settings'];
    if (isRecord(today)) {
        saveTodaySettings(collectTodaySettings(today));
        applied.push('today-settings');
    }
    const hideRead = booleanMap(map['hide-read-by-folder']);
    if (hideRead !== null) {
        saveHideReadByFolder(hideRead);
        applied.push('hide-read-by-folder');
    }
    const ignored = booleanMap(map['ignored-folders']);
    if (ignored !== null) {
        saveIgnoredFolders(ignored);
        applied.push('ignored-folders');
    }
    const readingDepth = map['reading-depth'];
    if (isRecord(readingDepth)) {
        saveReadingDepthSettings(parseReadingDepthSettings(readingDepth));
        applied.push('reading-depth');
    }
    const beats = map['beats'];
    if (isRecord(beats) && Array.isArray(beats['beats'])) {
        saveBeatSettings(parseBeatSettings(beats));
        applied.push('beats');
    }
    const notificationsEnabled = map['notifications-enabled'];
    if (typeof notificationsEnabled === 'boolean') {
        saveNotificationsEnabled(notificationsEnabled);
        applied.push('notifications-enabled');
    }
    const briefingSchedule = map['briefing-schedule'];
    if (isRecord(briefingSchedule)) {
        saveBriefingSchedule(parseBriefingSchedule(JSON.stringify(briefingSchedule)));
        applied.push('briefing-schedule');
    }
    const quiet = map['quiet-hours'];
    if (isRecord(quiet)) {
        saveQuietHours(parseQuietHours(JSON.stringify(quiet)));
        applied.push('quiet-hours');
    }
    return applied;
}

function collectViewSettings(): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {};
    for (const [key, value] of Object.entries(readViewSettings()))
        out[key] = value as unknown as Record<string, unknown>;
    // Keep the default row under a stable key so the per-view API owns it.
    out['default'] = readDefaultViewSettings() as unknown as Record<string, unknown>;
    return out;
}

function collectTodaySettings(today: Record<string, unknown>): TodaySettings {
    const excluded = stringArray(today['excludedFolderIds']) ?? [];
    const perFolder = typeof today['perFolder'] === 'number' ? today['perFolder'] : DEFAULT_PER_FOLDER;
    const listView = typeof today['listView'] === 'string' ? today['listView'] : 'medium';
    return {
        excludedFolderIds: excluded,
        perFolder,
        unreadOnly: true,
        listView: listView as TodaySettings['listView'],
        interestingFirst: today['interestingFirst'] === true,
    };
}

/** Pull the account map, apply it locally, and tell the sidebar to re-read. */
export async function pullSettings(): Promise<void> {
    const before = settingsGeneration();
    try {
        // A previous session may have left local changes unsynced (failed push,
        // reload during in-flight push). Push local state first; never overwrite it.
        if (hasUnsyncedSettingsChange() && !hasPendingSettingsPush() && settingsGeneration() === before) {
            await pushSettingsNow();
        }
        if (hasPendingSettingsPush() || hasUnsyncedSettingsChange() || settingsGeneration() !== before) return;
        const body = (await apiFetch('/settings')) as { settings?: unknown };
        const viewBody = await viewSettingsApi.fetch().catch(() => null);
        // A malformed or partial response is not proof that every saved view row
        // was removed; treating it as empty would wipe local and then server rows.
        const serverViews = isRecord(viewBody?.settings) ? viewBody.settings : null;
        // A local change during the in-flight pull means the local copy is newer.
        if (hasPendingSettingsPush() || hasUnsyncedSettingsChange() || settingsGeneration() !== before) return;
        const applied = withSettingsPushSuppressed(() => {
            const merged = applySyncedSettings(body.settings ?? {});
            if (serverViews) applySyncedSettings({ 'view-settings': serverViews });
            const localViewSettings = collectViewSettings();
            if (serverViews && Object.keys(localViewSettings).length && !Object.keys(serverViews).length) {
                void viewSettingsApi.save(localViewSettings);
            }
            return merged;
        });
        // A stale id from another device is dropped once the full library is
        // known; the prune saves through the normal savers and queues a push.
        pruneSettingsAgainstLastLibrary();
        if (typeof window !== 'undefined') {
            // The open article list reads view settings at load time; a pulled
            // change must reload it, not wait for the next navigation.
            if (applied.includes('view-settings') || applied.includes('default-view-settings')) {
                window.dispatchEvent(new CustomEvent('view-settings-changed'));
            }
            if (applied.includes('today-settings')) window.dispatchEvent(new CustomEvent('today-settings-changed'));
            window.dispatchEvent(new CustomEvent('settings-synced'));
        }
    } catch (err) {
        console.warn('settings pull failed; keeping local settings', err);
    }
}

/** Push the current local map. Last write wins; failures retry on the next change. */
export async function pushSettingsNow(): Promise<void> {
    const generation = settingsGeneration();
    try {
        await apiFetch('/settings', { method: 'PUT', body: JSON.stringify({ settings: collectSyncedSettings() }) });
        const viewSettings = collectViewSettings();
        const deletedViewKeys = loadDeletedViewKeys();
        const patch = viewSettingsSyncPatch(viewSettings, deletedViewKeys);
        if (Object.keys(patch).length) await viewSettingsApi.save(patch);
        if (settingsGeneration() === generation) forgetDeletedViewKeys(deletedViewKeys);
        markSettingsSynced(generation);
    } catch (err) {
        console.warn('settings push failed; will retry on the next change', err);
    }
}

/**
 * Drop every synced key from this browser, so the next account to sign in
 * here never flashes the previous account's sidebar before its own pull
 * lands. Device chrome (width, auto-hide, collapse) is untouched.
 */
export function clearSyncedSettings(): void {
    resetSettingsPruneLibrary();
    clearDeletedViewKeys();
    for (const key of [
        INTERESTING_SHADOW_KEY,
        INTERESTING_ORDER_KEY,
        INTERESTING_STRICTNESS_KEY,
        'times-up:interesting-unread-only',
        VIEW_SETTINGS_KEY,
        DEFAULT_VIEW_SETTINGS_KEY,
        SIDEBAR_SECTIONS_KEY,
        VIEWS_ORDER_KEY,
        FEED_SORT_KEY,
        TODAY_SETTINGS_KEY,
        HIDE_READ_KEY,
        IGNORED_KEY,
        'times-up:quiet-hours',
        READING_DEPTH_KEY,
        NOTIFICATIONS_ENABLED_KEY,
        BRIEFING_SCHEDULE_KEY,
        BEATS_KEY,
    ]) {
        try {
            localStorage.removeItem(key);
        } catch {
            // already gone
        }
    }
    clearSettingsDirtyMarker();
}
