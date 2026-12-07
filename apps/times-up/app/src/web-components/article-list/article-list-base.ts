import { Virtualizer } from '@tanstack/virtual-core';
import {
    QueryController,
    fetchLibrary,
    libraryKey,
    type ReactiveController,
    type ReactiveControllerHost,
} from '../../packages/data/query';
import { isLoading, type LoadState } from './loading/article-list-load-state';
import { isRefreshing } from './loading/article-list-refresh';
import { DwellTracker } from './view/article-list-dwell';
import { attachHostListeners, teardownHost } from './loading/article-list-lifecycle';
import { anchor, paint as paintRegions, type Regions } from './view/article-list-paint';
import { refreshSavedArticles } from './slideshow/article-list-slideshow';
import type { Article, ArticleSort, Feed, Folder, ListViewType, View } from '../../packages/core/types';
import { createRowExcerptObserver, observeVisibleRows } from './render/article-list-row-excerpts';
import type { MenuAnchor } from '../feed-menu/feed-menu';
import type { RowHighlight } from '../../packages/core/types';
import { mountFeedFoldersMenu } from './view/article-list-feed-folders';
import { defineArticleListProps } from './view/article-list-reactive';

interface Library {
    folders: Folder[];
    feeds: Feed[];
}

export abstract class ArticleListBase extends HTMLElement implements ReactiveControllerHost {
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
    protected firstPaintDone = false;
    readonly regionNodes = new Map<Comment, Node>();
    readonly anchors: Regions;
    protected readonly scrollEl: HTMLDivElement;
    readonly renderRoot: ShadowRoot;

    library = new QueryController<Library>(this, () => ({
        queryKey: libraryKey,
        queryFn: () => fetchLibrary(),
    }));

    constructor() {
        super();
        const shadow = this.attachShadow({ mode: 'open' });
        this.renderRoot = shadow;
        const cssText = (this.constructor as unknown as { styles: { cssText: string } }).styles.cssText;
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
        shadow.appendChild(this.scrollEl);
        this.scrollElRef.value = this.scrollEl;

        mountFeedFoldersMenu(this, shadow);

        defineArticleListProps(this);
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

    isAlive(): boolean {
        return this.isConnected;
    }

    protected abstract willUpdate(changed: Map<string, unknown>): void;

    protected abstract updated(changed: Map<string, unknown>): void;
}
