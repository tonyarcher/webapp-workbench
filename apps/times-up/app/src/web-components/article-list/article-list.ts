import { Virtualizer } from '@tanstack/virtual-core';
import {
    QueryController,
    fetchLibrary,
    libraryKey,
    type ReactiveController,
    type ReactiveControllerHost,
} from '../../packages/data/query';
import { markShownReadAction, openArticleAction } from './article-list-actions';
import { applyResumeAction, prepareArticleTarget, revealArticleAction } from './article-list-targets';
import {
    bulkDerankAction,
    bulkMarkReadAction,
    bulkStarAction,
    clearSelectionAction,
    toggleArticleSavedAction,
} from './article-list-selection';
import { onRowClickAction, toggleSelectCursorAction, toggleStarCursorAction } from './article-list-cursor';
import {
    applyPendingFeedsRefresh,
    isRefreshing,
    libraryFeedsOf,
    onFeedsRefreshedAction,
    refreshViewAction,
    setRefreshingKey as setRefreshingKeyAction,
} from './article-list-refresh';
import { reinitVirtualizer, resetList } from './article-list-loading';
import { initialLoadState, isIdle, isLoading, type LoadState } from './article-list-load-state';
import { interestingActiveFor } from './article-list-interesting';
import { DEFAULT_INTERESTING_STRICTNESS } from '../../services/interests/interesting-settings';
import { DwellTracker } from './article-list-dwell';
import { handleKeyDown, showShortcutsAction } from './article-list-keyboard';
import {
    syncScrollBindings as syncScrollBindingsLayout,
    trackPointerActivity,
    updateCols as updateColsLayout,
} from './article-list-layout';
import { attachHostListeners, teardownHost } from './article-list-lifecycle';
import {
    advancedMarkScrollAction,
    advancedUnreadAction,
    onSearchQueryAction,
    onSearchScopeAction,
    toggleAdvancedAction,
} from './article-list-advanced';
import { onStarAction, onToggleDerankAction } from './article-list-star-derank';
import { DEFAULT_PAGE_SIZE, DEFAULT_VIEW_SETTINGS, readViewSettings } from './article-list-settings';
import { feedTitleOf, viewKeyOf, viewRefreshKeyOf, viewTitleOf } from './article-list-view-scope';
import { DEFAULT_CARD_COLS, virtualizerOptionsFor } from './article-list-virtualizer';
import { DEFAULT_CATCH_UP_BUDGET } from '../../services/reading/catch-up';
import { anchor, paint as paintRegions, type Regions } from './article-list-paint';
import { handleSlideshowUpdated, handleSlideshowWillUpdate, refreshSavedArticles } from './article-list-slideshow';
import type { Article, ArticleSort, Feed, Folder, ListViewType, View } from '../../packages/core/types';
import { areHighlightsEnabled } from '../../services/content/highlights';
import { syncHighlightsEnabled, toggleRowHighlight, type RowHighlightsHost } from './article-list-row-highlights';

import { createRowExcerptObserver, observeVisibleRows } from './article-list-row-excerpts';
import {
    applyAllViewsAction,
    canUndoMute as canUndoMuteHost,
    currentViewKey as currentViewKeyHost,
    freshnessLabel as freshnessLabelHost,
    folderFeeds as folderFeedsHost,
    handleUpdate as handleUpdateHost,
    loadViewSettings as loadViewSettingsHost,
    onArticleRead as onArticleReadHost,
    onArticleStarred as onArticleStarredHost,
    onInterestingStrictness as onInterestingStrictnessHost,
    onMarkBefore as onMarkBeforeHost,
    onRetryLibrary as onRetryLibraryHost,
    onScroll as onScrollHost,
    onUndoMute as onUndoMuteHost,
    saveViewSettings as saveViewSettingsHost,
    scopeLabel as scopeLabelHost,
    setListViewPref as setListViewPrefHost,
    setSortPref as setSortPrefHost,
    syncInterestingCount as syncInterestingCountHost,
    toggleUnread as toggleUnreadHost,
} from './article-list-host-handlers';
import type { MenuAnchor } from '../feed-menu/feed-menu';
import type { RowHighlight } from '../../packages/core/types';
import '../advanced-menu/advanced-menu';
import { mountFeedFoldersMenu } from './article-list-feed-folders';
import '../lazy-img/lazy-img';
import '../video-header/video-header';
import styles from './article-list.css?inline';

interface Library {
    folders: Folder[];
    feeds: Feed[];
}

export { INTERESTING_BATCH } from './article-list-interesting';

/** Vanilla custom element; behavior lives in typed `article-list-*` host modules. */
export class ArticleList extends HTMLElement implements ReactiveControllerHost {
    static styles = { cssText: styles };

    declare view: View;
    declare resumeArticleId: string | null;
    declare deepLinkArticleId: string | null;
    declare active: boolean;
    declare items: Article[];
    declare loadState: LoadState;
    declare unreadOnly: boolean;
    declare hideRead: boolean;
    declare markOnScroll: boolean;
    declare priorityOnly: boolean;
    declare priorityHidden: number;
    declare selectedIds: string[];
    declare sort: ArticleSort;
    declare cursor: number;
    declare listView: ListViewType;
    declare maxCardCols: number;
    declare cols: number;
    declare pageSize: number;
    declare advancedOpen: boolean;
    declare marking: boolean;
    declare catchUpBudget: number;
    declare advancedAnchor: MenuAnchor | null;
    declare interestingStrictness: number;
    declare loadError: string | null;
    /** Articles hidden by mute filters in the current loaded batch/page. */
    declare mutedHidden: number;
    declare rowExcerpts: Record<string, string | null>;
    rowExcerptPending = new Set<string>();
    excerptObserver: IntersectionObserver | null = null;
    declare highlightsOn: boolean;
    declare rowHighlights: {
        open: Record<string, boolean>;
        loading: Record<string, boolean>;
        data: Record<string, RowHighlight | null>;
    };
    declare slideshowIndex: number;
    declare slideshowAutoAdvance: boolean;
    declare savedArticleIds: Set<string>;
    declare activeRefreshKeys: string[];

    slideshowAutoTimer: ReturnType<typeof setTimeout> | null = null;
    slideshowMarked = new Set<string>();
    slideshowSuppressRead = new Set<string>();

    scrollElRef: { value: HTMLDivElement | null } = { value: null };
    virtualizer!: Virtualizer<HTMLDivElement, HTMLDivElement>;
    virtualizerCleanup?: () => void;
    cursors = new Map<string, string | undefined>();
    searchScope = 'all';
    feedHasMore = new Map<string, boolean>();
    hasMoreSingle = true;
    lastViewKey = '';
    resumeApplied = false;
    deepLinkArticle: Article | null = null;
    lastFeedSetKey = '';
    dwell = new DwellTracker();
    selectAnchor = -1;
    lastAutoMark = 0;
    resizeObserver: ResizeObserver | undefined;
    boundScrollEl: HTMLDivElement | null = null;
    feedWindowOffset = 0;
    refreshJobs = new Map<string, Promise<void>>();
    pendingFeedsRefresh = false;
    interestingHideReadFolderId: string | null = null;

    private readonly controllers = new Set<ReactiveController>();
    private changedProperties = new Map<string, unknown>();
    private updatePending = false;
    private updatePromise: Promise<boolean> = Promise.resolve(true);
    private resolveUpdate: ((value: boolean) => void) | null = null;
    private firstPaintDone = false;
    readonly regionNodes = new Map<Comment, Node>();
    readonly anchors: Regions;
    private readonly scrollEl: HTMLDivElement;
    readonly renderRoot: ShadowRoot;

    library = new QueryController<Library>(this, () => ({
        queryKey: libraryKey,
        queryFn: () => fetchLibrary(),
    }));

    constructor() {
        super();
        const shadow = this.attachShadow({ mode: 'open' });
        this.renderRoot = shadow;
        const cssText = (this.constructor as typeof ArticleList).styles.cssText;
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        shadow.adoptedStyleSheets = [sheet];
        this.anchors = {
            toolbar: anchor(shadow),
            selection: anchor(shadow),
            hint: anchor(shadow),
            advanced: anchor(shadow),
            slideshow: anchor(shadow),
            loadError: anchor(shadow),
        };
        this.scrollEl = document.createElement('div');
        this.scrollEl.className = 'scroll';
        this.scrollEl.addEventListener('scroll', this.onScroll);
        shadow.appendChild(this.scrollEl);
        this.scrollElRef.value = this.scrollEl;

        mountFeedFoldersMenu(this, shadow);

        defineReactive(this, 'view', { kind: 'all' } satisfies View);
        defineReactive(this, 'resumeArticleId', null);
        defineReactive(this, 'deepLinkArticleId', null);
        defineReactive(this, 'active', true);
        defineReactive(this, 'items', [] as Article[]);
        defineReactive(this, 'loadState', initialLoadState());
        defineReactive(this, 'unreadOnly', false);
        defineReactive(this, 'hideRead', false);
        defineReactive(this, 'markOnScroll', false);
        defineReactive(this, 'priorityOnly', false);
        defineReactive(this, 'priorityHidden', 0);
        defineReactive(this, 'selectedIds', [] as string[]);
        defineReactive(this, 'sort', 'hot' as ArticleSort);
        defineReactive(this, 'cursor', -1);
        defineReactive(this, 'listView', 'detailed' as ListViewType);
        defineReactive(this, 'maxCardCols', DEFAULT_VIEW_SETTINGS.maxCardCols);
        defineReactive(this, 'cols', DEFAULT_CARD_COLS);
        defineReactive(this, 'pageSize', DEFAULT_PAGE_SIZE);
        defineReactive(this, 'advancedOpen', false);
        defineReactive(this, 'marking', false);
        defineReactive(this, 'catchUpBudget', DEFAULT_CATCH_UP_BUDGET);
        defineReactive(this, 'advancedAnchor', null as MenuAnchor | null);
        defineReactive(this, 'interestingStrictness', DEFAULT_INTERESTING_STRICTNESS);
        defineReactive(this, 'loadError', null as string | null);
        defineReactive(this, 'mutedHidden', 0);
        defineReactive(this, 'rowExcerpts', {} as Record<string, string | null>);
        defineReactive(this, 'highlightsOn', areHighlightsEnabled());
        defineReactive(this, 'rowHighlights', { open: {}, loading: {}, data: {} });
        defineReactive(this, 'slideshowIndex', 0);
        defineReactive(this, 'slideshowAutoAdvance', false);
        defineReactive(this, 'savedArticleIds', new Set<string>());
        defineReactive(this, 'activeRefreshKeys', [] as string[]);
    }
    addController(controller: ReactiveController): void {
        this.controllers.add(controller);
    }
    removeController(controller: ReactiveController): void {
        this.controllers.delete(controller);
    }
    requestUpdate(name?: string, oldValue?: unknown): void {
        if (name !== undefined && !this.changedProperties.has(name)) this.changedProperties.set(name, oldValue);
        if (this.updatePending || !this.isConnected) return;
        this.updatePending = true;
        this.updatePromise = new Promise((resolve) => {
            this.resolveUpdate = resolve;
        });
        queueMicrotask(() => this.performUpdate());
    }

    get updateComplete(): Promise<boolean> {
        return this.updatePromise;
    }

    private performUpdate(): void {
        if (!this.updatePending) return;
        this.updatePending = false;
        if (!this.isConnected) {
            this.resolveUpdate?.(true);
            this.resolveUpdate = null;
            return;
        }
        const changed = this.changedProperties;
        this.changedProperties = new Map();
        for (const controller of this.controllers) controller.hostUpdate?.();
        this.willUpdate(changed);
        this.paint();
        for (const controller of this.controllers) controller.hostUpdated?.();
        this.updated(changed);
        this.resolveUpdate?.(true);
        this.resolveUpdate = null;
    }

    connectedCallback(): void {
        for (const controller of this.controllers) controller.hostConnected?.();
        attachHostListeners(this as never);
        void refreshSavedArticles(this as never);
        if (!this.excerptObserver) this.excerptObserver = createRowExcerptObserver(this, this.scrollEl);
        this.requestUpdate();
    }

    disconnectedCallback(): void {
        for (const controller of this.controllers) controller.hostDisconnected?.();
        this.excerptObserver?.disconnect();
        this.excerptObserver = null;
        teardownHost(this as never);
    }

    private paint(): void {
        paintRegions(this as never);
        observeVisibleRows(this.excerptObserver, this.scrollEl);
    }

    rowExcerpt(articleId: string): string | null | undefined {
        return this.rowExcerpts[articleId];
    }

    /** True while this view's own refresh job runs. Other folders track their own keys. */
    get refreshing(): boolean {
        return isRefreshing(this as never);
    }

    /** True while a page fetch is in flight or queued; the footer renders "Loading…". */
    get loading(): boolean {
        return isLoading(this.loadState);
    }

    get gen(): number {
        return this.loadState.gen;
    }

    setRefreshingKey(key: string, active: boolean): void {
        setRefreshingKeyAction(this as never, key, active);
    }

    libraryFeeds(): Feed[] {
        return libraryFeedsOf(this as never);
    }

    async refreshTick(): Promise<void> {
        await fetchLibrary();
    }

    isAlive(): boolean {
        return this.isConnected;
    }

    updateCols(): void {
        updateColsLayout(this as never);
    }

    // Stable arrow identities: the lifecycle module adds and removes these on window.
    onStorage = (e: StorageEvent) => {
        syncHighlightsEnabled(this as unknown as RowHighlightsHost, e.key);
    };
    onHighlightsEnabledChanged = () => {
        syncHighlightsEnabled(this as unknown as RowHighlightsHost, null);
    };
    onMuteRulesChanged = () => void resetList(this as never);
    onViewSettingsChanged = () => {
        loadViewSettingsHost(this);
        this.requestUpdate();
    };
    onPointerActivity = (e: Event) => trackPointerActivity(this as never, e);
    onArticleStarred = (e: Event) => onArticleStarredHost(this, e);
    onArticleRead = (e: Event) => onArticleReadHost(this, e);
    onFeedsRefreshed = () => onFeedsRefreshedAction(this as never);
    onKeyDown = (e: KeyboardEvent) => handleKeyDown(this as never, e);
    onToggleDerank = (e: Event) => onToggleDerankAction(this as never, e);
    willUpdate(changed: Map<string, unknown>): void {
        if (changed.has('view')) {
            this.dwell.flushViewChange();
            this.markOnScroll = readViewSettings()[viewKeyOf(this.view)]?.markOnScroll ?? false;
            this.loadViewSettings();
        }
        prepareArticleTarget(this, changed);
        handleSlideshowWillUpdate(this as never, changed);
        if (this.virtualizer) {
            this.virtualizer.setOptions(virtualizerOptionsFor(this as never));
            this.virtualizer._willUpdate();
        }
    }
    updated(changed: Map<string, unknown>): void {
        if (!this.firstPaintDone) {
            this.firstPaintDone = true;
            reinitVirtualizer(this as never);
            syncScrollBindingsLayout(this as never);
        }
        handleUpdateHost(this, currentViewKeyHost(this));
        syncInterestingCountHost(this, changed);
        applyPendingFeedsRefresh(this as never, changed);
        handleSlideshowUpdated(this as never, changed);
        syncScrollBindingsLayout(this as never);
        if (isIdle(this.loadState)) applyResumeAction(this as never);
    }

    interestingActive(): boolean {
        return interestingActiveFor(this.view);
    }
    onRetryLibrary(): void {
        onRetryLibraryHost();
    }
    onScroll = () => {
        onScrollHost(this);
    };

    folderFeeds(): Feed[] {
        return folderFeedsHost(this);
    }

    private loadViewSettings(): void {
        loadViewSettingsHost(this);
    }

    saveViewSettings(): void {
        saveViewSettingsHost(this);
    }

    async reset(): Promise<void> {
        await resetList(this as never);
    }
    onRetryArticles(): void {
        void resetList(this as never);
    }
    onUndoMute(): void {
        onUndoMuteHost();
    }

    canUndoMute(): boolean {
        return canUndoMuteHost();
    }

    isHighlightOpen(articleId: string): boolean {
        return !!this.rowHighlights.open[articleId];
    }
    highlightResult(articleId: string): RowHighlight | null | undefined {
        return this.rowHighlights.data[articleId];
    }
    highlightLoading(articleId: string): boolean {
        return !!this.rowHighlights.loading[articleId];
    }
    onToggleRowHighlight(e: Event, articleId: string): void {
        e.stopPropagation();
        toggleRowHighlight(this as never, articleId);
    }

    viewTitle(): string {
        return viewTitleOf(this.view, this.library.data);
    }

    feedTitle(feedId: string): string | undefined {
        return feedTitleOf(feedId, this.library.data);
    }

    feedIcon(feedId: string): string | undefined {
        return this.library.data?.feeds.find((f) => f.id === feedId)?.icon;
    }

    revealArticle(article: Article): void {
        revealArticleAction(this as never, article);
    }

    async openArticle(article: Article): Promise<void> {
        await openArticleAction(this as never, article);
    }

    showShortcuts(): void {
        showShortcutsAction();
    }

    toggleStarCursor(): void {
        toggleStarCursorAction(this as never);
    }

    toggleUnread(): void {
        toggleUnreadHost(this);
    }

    setListView(listView: ListViewType): void {
        setListViewPrefHost(this, listView);
    }

    setSort = (sort: ArticleSort): void => setSortPrefHost(this, sort);

    onRowClick(e: MouseEvent, index: number): void {
        onRowClickAction(this as never, e, index);
    }

    toggleSelectCursor(): void {
        toggleSelectCursorAction(this as never);
    }

    clearSelection(): void {
        clearSelectionAction(this as never);
    }

    async onBulkMarkRead(): Promise<void> {
        await bulkMarkReadAction(this as never);
    }

    async onBulkStar(): Promise<void> {
        await bulkStarAction(this as never);
    }
    onSaveArticle = (article: Article): Promise<void> => toggleArticleSavedAction(this as never, article);
    onSavedArticlesChanged = (): void => void refreshSavedArticles(this as never);

    async onBulkDerank(): Promise<void> {
        bulkDerankAction(this as never);
        this.requestUpdate();
    }
    onToggleAdvanced = (e: Event): void => toggleAdvancedAction(this as never, e);
    onAdvancedUnread = (e: Event): void => advancedUnreadAction(this as never, e);
    onAdvancedMarkScroll = (e: Event): void => advancedMarkScrollAction(this as never, e);

    onApplyAllViews(): void {
        applyAllViewsAction(this);
    }
    onSearchQuery = (q: string): void => onSearchQueryAction(this, q);
    onSearchScope = (scope: string): void => onSearchScopeAction(this, scope);

    scopeLabel(): string {
        return scopeLabelHost(this);
    }

    freshnessLabel(): string {
        return freshnessLabelHost(this);
    }

    async onMarkBefore(e: Event): Promise<void> {
        await onMarkBeforeHost(this, e);
    }

    async onRefresh(): Promise<void> {
        await refreshViewAction(this as never, viewRefreshKeyOf(this.view));
    }

    async onStar(e: Event, article: Article): Promise<void> {
        await onStarAction(this as never, e, article);
    }
    onInterestingStrictness(e: Event): void {
        onInterestingStrictnessHost(this, e);
    }

    async onMarkShownRead(): Promise<void> {
        await markShownReadAction(this as never);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'article-list': ArticleList;
    }
}

customElements.define('article-list', ArticleList);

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
