import { elementScroll, observeElementOffset, observeElementRect, type Virtualizer } from '@tanstack/virtual-core';
import { getScopedItem, removeScopedItem, setScopedItem } from '../../services/account-scope';
import type { ArticleSort, Feed, Folder, ListViewType, View } from '../../types';

const FIVE_PER_PAGE = 5;
const TEN_PER_PAGE = 10;
const TWENTY_PER_PAGE = 20;
const FIFTY_PER_PAGE = 50;
const HUNDRED_PER_PAGE = 100;
const FIVE_HUNDRED_PER_PAGE = 500;
const MAX_CARD_COLS = 6;
const MINUTE_MS = 60_000;
const HEADLINE_ROW_HEIGHT = 46;
const STANDARD_ROW_HEIGHT = 82;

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
export const CARD_MIN_WIDTH = 240;
export const CARD_HEIGHT = 470;
export const CARD_ROW_GAP = 32;
export const CARD_ROW_HEIGHT = CARD_HEIGHT + CARD_ROW_GAP;
export const DEFAULT_CARD_COLS = 3;

export interface ViewSettings {
    listView: ListViewType;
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
    const sort: ArticleSort =
        input?.sort === 'newest' || input?.sort === 'oldest' || input?.sort === 'need' ? input.sort : 'hot';
    const maxCardCols =
        typeof input?.maxCardCols === 'number'
            ? Math.min(MAX_CARD_COLS, Math.max(2, Math.round(input.maxCardCols)))
            : DEFAULT_VIEW_SETTINGS.maxCardCols;
    return {
        listView,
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
    try {
        removeScopedItem(VIEW_SETTINGS_KEY);
    } catch {
        // storage unavailable; the badges just keep their old overrides
    }
}

export function viewKeyOf(view: View): string {
    if (view.kind === 'feed') return `feed:${view.id}`;
    if (view.kind === 'folder') return `folder:${view.id}`;
    if (view.kind === 'interesting') return `interesting:${view.id}`;
    return 'all';
}

export function viewTitleOf(view: View, library: { feeds: Feed[]; folders: Folder[] } | undefined): string {
    if (!library) return 'Articles';
    if (view.kind === 'feed') return library.feeds.find((f) => f.id === view.id)?.title ?? 'Feed';
    if (view.kind === 'folder') return library.folders.find((f) => f.id === view.id)?.title ?? 'Folder';
    if (view.kind === 'interesting') {
        const title = library.folders.find((f) => f.id === view.id)?.title ?? 'Folder';
        return `Interesting in ${title}`;
    }
    if (view.kind === 'search') return view.q?.trim() ? `Search: ${view.q.trim()}` : 'Search';
    return 'All';
}

export function feedTitleOf(feedId: string, library: { feeds: Feed[] } | undefined): string | undefined {
    return library?.feeds.find((f) => f.id === feedId)?.title;
}

export function scopeLabelOf(view: View, library: { feeds: Feed[]; folders: Folder[] } | undefined): string {
    if (!library) return '';
    if (view.kind === 'feed') return library.feeds.find((f) => f.id === view.id)?.title ?? 'Feed';
    if (view.kind === 'folder') return library.folders.find((f) => f.id === view.id)?.title ?? 'Folder';
    if (view.kind === 'interesting')
        return `Interesting in ${library.folders.find((f) => f.id === view.id)?.title ?? 'Folder'}`;
    return 'All feeds';
}

export function folderFeedsOf(view: View, library: { feeds: Feed[] } | undefined): Feed[] {
    if ((view.kind !== 'folder' && view.kind !== 'interesting') || !library) return [];
    const id = view.id;
    return library.feeds.filter((f) => f.folderIds.includes(id));
}

/** Feeds for an explicit view, so jobs snapshot scope instead of reading live state. */
export function feedsForView(view: View, library: { feeds: Feed[] } | undefined): Feed[] {
    if (view.kind === 'feed') return library?.feeds.filter((f) => f.id === view.id) ?? [];
    if (view.kind === 'folder' || view.kind === 'interesting') return folderFeedsOf(view, library);
    return library?.feeds ?? [];
}

/** Every feed a view reads from: the folder's members, one feed, or all feeds. */
export function scopeFeedsFor(view: View, library: { feeds: Feed[] } | undefined): Feed[] {
    if (!library) return [];
    if (view.kind === 'feed') return library.feeds.filter((f) => f.id === view.id);
    if (view.kind === 'folder' || view.kind === 'interesting') return folderFeedsOf(view, library);
    return library.feeds;
}

/** Newest lastFetchedAt across the view's feeds, or null when none reported one. */
export function freshestFetchAt(view: View, library: { feeds: Feed[] } | undefined): number | null {
    let latest = 0;
    for (const feed of scopeFeedsFor(view, library)) {
        const ts = feed.lastFetchedAt ?? 0;
        if (ts > latest) latest = ts;
    }
    return latest > 0 ? latest : null;
}

/**
 * Short freshness label for the toolbar ("Updated 2m ago"). Empty when no
 * feed reported a fetch yet, so the toolbar shows nothing rather than a lie.
 * Clocks skew, so a future timestamp reads as just now.
 */
export function describeFreshness(fetchedAt: number | null, now: number): string {
    if (fetchedAt === null) return '';
    const minutes = Math.floor(Math.max(0, now - fetchedAt) / MINUTE_MS);
    if (minutes < 1) return 'Updated just now';
    if (minutes < 60) return `Updated ${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `Updated ${hours}h ago`;
    return `Updated ${Math.floor(hours / 24)}d ago`;
}

export function viewRefreshKeyOf(view: View): string {
    if (view.kind === 'feed') return `feed:${view.id}`;
    if (view.kind === 'folder') return `folder:${view.id}`;
    if (view.kind === 'interesting') return `interesting:${view.id}`;
    return 'all';
}

interface SettingsHost {
    view: View;
    listView: ListViewType;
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
}

export function virtualizerOptionsFor(host: {
    items: { id: string }[];
    listView: ListViewType;
    cols: number;
    scrollElRef: { value: HTMLDivElement | null };
    requestUpdate(): void;
}) {
    const cards = host.listView === 'cards';
    return {
        count: cards ? Math.max(1, Math.ceil(host.items.length / Math.max(1, host.cols))) : host.items.length,
        getScrollElement: () => host.scrollElRef.value ?? null,
        estimateSize: () =>
            cards ? CARD_ROW_HEIGHT : host.listView === 'headline' ? HEADLINE_ROW_HEIGHT : STANDARD_ROW_HEIGHT,
        getItemKey: (index: number) => (cards ? `row:${index}` : (host.items[index]?.id ?? index)),
        overscan: 8,
        scrollEndThreshold: 300,
        scrollToFn: elementScroll,
        observeElementRect,
        observeElementOffset,
        measureElement: measureRow,
        onChange: () => host.requestUpdate(),
    };
}

function measureRow(
    element: HTMLDivElement,
    entry: ResizeObserverEntry | undefined,
    instance: Virtualizer<HTMLDivElement, HTMLDivElement>,
): number {
    const box = entry?.borderBoxSize?.[0];
    if (box && box.blockSize > 0) return Math.round(box.blockSize);
    const height = element.offsetHeight;
    if (height > 0) return height;
    return instance.options.estimateSize(instance.indexFromElement(element));
}

/** Define a reactive accessor on a Lit host without a class field. */
export function defineReactive<T>(
    host: { requestUpdate(name: string, previous: T): void },
    name: string,
    initial: T,
): void {
    let current = initial;
    Object.defineProperty(host, name, {
        configurable: true,
        enumerable: true,
        get(): T {
            return current;
        },
        set(next: T): void {
            if (Object.is(current, next)) return;
            const previous = current;
            current = next;
            host.requestUpdate(name, previous);
        },
    });
}
