import { getScopedItem, setScopedItem } from '../../../services/account-scope';
import { scheduleSettingsPush } from '../../../services/alerts/settings-push';
import type { ArticleSort, ListDensity, ListViewType, View } from '../../../packages/core/types';
import { viewKeyOf } from './article-list-view-scope';
import { rememberDeletedViewKeys } from '../../../services/syncing/settings/view-setting-deletions';

const FIVE_PER_PAGE = 5;
const TEN_PER_PAGE = 10;
const TWENTY_PER_PAGE = 20;
const FIFTY_PER_PAGE = 50;
const HUNDRED_PER_PAGE = 100;
const FIVE_HUNDRED_PER_PAGE = 500;
const MAX_CARD_COLS = 6;
export const DEFAULT_PAGE_SIZE = 50;
export const PAGE_SIZES = [
    FIVE_PER_PAGE,
    TEN_PER_PAGE,
    TWENTY_PER_PAGE,
    FIFTY_PER_PAGE,
    HUNDRED_PER_PAGE,
    FIVE_HUNDRED_PER_PAGE,
] as const;
export const VIEW_SETTINGS_KEY = 'times-up:view-settings';
export const DEFAULT_VIEW_SETTINGS_KEY = 'times-up:default-view-settings';
export interface ViewSettings {
    listView: ListViewType;
    density: ListDensity;
    sort: ArticleSort;
    pageSize: number;
    maxCardCols: number;
    unreadOnly: boolean;
    hideRead: boolean;
    markOnScroll: boolean;
    priorityOnly: boolean;
}

/** Built-in reading defaults, used until the reader saves their own. */
export const DEFAULT_VIEW_SETTINGS: ViewSettings = {
    listView: 'detailed',
    density: 'comfortable',
    sort: 'hot',
    pageSize: DEFAULT_PAGE_SIZE,
    maxCardCols: 4,
    unreadOnly: false,
    hideRead: false,
    markOnScroll: false,
    priorityOnly: false,
};

export function clampPageSize(n: unknown): number {
    return typeof n === 'number' && (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE;
}

/** Coerce stored or edited settings into a complete, in-range object. */
export function normalizeViewSettings(input: Partial<ViewSettings> | null | undefined): ViewSettings {
    const listView: ListViewType =
        input?.listView === 'headline' || input?.listView === 'cards' || input?.listView === 'slideshow'
            ? input.listView
            : 'detailed';
    const density: ListDensity = input?.density === 'compact' ? 'compact' : 'comfortable';
    const sort: ArticleSort =
        input?.sort === 'newest' || input?.sort === 'oldest' || input?.sort === 'need' ? input.sort : 'hot';
    const maxCardCols =
        typeof input?.maxCardCols === 'number'
            ? Math.min(MAX_CARD_COLS, Math.max(2, Math.round(input.maxCardCols)))
            : DEFAULT_VIEW_SETTINGS.maxCardCols;
    return {
        listView,
        density,
        sort,
        pageSize: clampPageSize(input?.pageSize),
        maxCardCols,
        unreadOnly: input?.unreadOnly === true,
        hideRead: input?.hideRead === true,
        markOnScroll: input?.markOnScroll === true,
        priorityOnly: input?.priorityOnly === true,
    };
}

export function readViewSettings(): Record<string, ViewSettings> {
    try {
        const raw = getScopedItem(VIEW_SETTINGS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as Record<string, ViewSettings>;
        return typeof parsed === 'object' && parsed ? parsed : {};
    } catch {
        return {};
    }
}

/** Reading defaults the reader saved in Settings, or the built-in defaults. */
export function readDefaultViewSettings(): ViewSettings {
    try {
        const raw = getScopedItem(DEFAULT_VIEW_SETTINGS_KEY);
        if (!raw) return { ...DEFAULT_VIEW_SETTINGS };
        return normalizeViewSettings(JSON.parse(raw) as Partial<ViewSettings>);
    } catch {
        return { ...DEFAULT_VIEW_SETTINGS };
    }
}

export function saveDefaultViewSettings(settings: ViewSettings): void {
    try {
        setScopedItem(DEFAULT_VIEW_SETTINGS_KEY, JSON.stringify(normalizeViewSettings(settings)));
    } catch {
        // storage unavailable; the defaults just do not persist
    }
    scheduleSettingsPush();
}

/** Replace the per-view map (already-normalized entries) and queue a sync push. */
export function saveViewSettingsMap(map: Record<string, ViewSettings>): void {
    const normalized: Record<string, ViewSettings> = {};
    for (const [key, value] of Object.entries(map)) normalized[key] = normalizeViewSettings(value);
    const removed = Object.keys(readViewSettings()).filter((key) => !(key in normalized));
    if (removed.length) rememberDeletedViewKeys(removed);
    try {
        setScopedItem(VIEW_SETTINGS_KEY, JSON.stringify(normalized));
    } catch {
        // storage unavailable; the per-view settings just do not persist
    }
    scheduleSettingsPush();
}

/** Settings a view should use: its own saved values, else the reading defaults. */
export function readViewSettingsFor(view: View): ViewSettings {
    return normalizeViewSettings(readViewSettings()[viewKeyOf(view)] ?? readDefaultViewSettings());
}

/**
 * Make the reading defaults apply to every view. Per-view overrides are
 * dropped, so a later default change reaches the views again. The caller
 * dispatches `view-settings-changed` if the open list should reload now.
 */
export function applyDefaultToAllViews(settings: ViewSettings): void {
    saveDefaultViewSettings(settings);
    // An empty map clears the overrides and still pushes the deletion to the
    // account document; removing the local key alone would leave the server's
    // old overrides to come back on the next pull.
    saveViewSettingsMap({});
}

interface SettingsHost {
    view: View;
    listView: ListViewType;
    density: ListDensity;
    sort: ArticleSort;
    pageSize: number;
    maxCardCols: number;
    unreadOnly: boolean;
    hideRead: boolean;
    markOnScroll: boolean;
    priorityOnly: boolean;
    updateCols(): void;
}

function applyViewSettings(host: SettingsHost, saved: ViewSettings): void {
    const settings = normalizeViewSettings(saved);
    host.listView = settings.listView;
    host.density = settings.density;
    host.sort = settings.sort;
    host.pageSize = settings.pageSize;
    host.maxCardCols = settings.maxCardCols;
    // Interesting ranks a bounded recent batch; unreadOnly starves it once
    // items are read, so never apply it to Interesting views.
    host.unreadOnly = host.view.kind === 'interesting' ? false : settings.unreadOnly;
    // hideRead doubles as the transient "just marked these read" flag in normal
    // views. Only persist it for Interesting, where it is the unread filter.
    host.hideRead = host.view.kind === 'interesting' ? settings.hideRead : false;
    host.markOnScroll = settings.markOnScroll;
    host.priorityOnly = (host.view.kind === 'folder' || host.view.kind === 'feed') && settings.priorityOnly;
    host.updateCols();
}

/**
 * Per-view layout and filters. A view with its own saved values keeps them;
 * any other view, including an Interesting smart folder, uses the reading
 * defaults from Settings. The background badge refresh uses the same lookup,
 * so the badge and the list agree.
 */
export function loadViewSettingsFor(host: SettingsHost): void {
    applyViewSettings(host, readViewSettingsFor(host.view));
}

export function saveViewSettingsFor(host: SettingsHost): void {
    const map = readViewSettings();
    map[viewKeyOf(host.view)] = {
        listView: host.listView,
        density: host.density,
        sort: host.sort,
        pageSize: host.pageSize,
        maxCardCols: host.maxCardCols,
        unreadOnly: host.unreadOnly,
        hideRead: host.view.kind === 'interesting' ? host.hideRead : false,
        markOnScroll: host.markOnScroll,
        priorityOnly: (host.view.kind === 'folder' || host.view.kind === 'feed') && host.priorityOnly,
    };
    try {
        setScopedItem(VIEW_SETTINGS_KEY, JSON.stringify(map));
    } catch {
        // ignore
    }
    scheduleSettingsPush();
}
