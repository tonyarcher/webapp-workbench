import type { ReactiveController, ReactiveControllerHost } from '../../packages/data/query';
import { fetchLibrary, libraryKey, QueryController, queryClient } from '../../packages/data/query';
import { navigate } from '../../packages/core/router';
import { requestAddFeed } from '../../services/feeds/add-feed-intent';
import { loadInterestingCount } from '../../services/interests/interesting-counts';
import { orderedInterestingFolderIds, saveInterestingOrder } from '../../services/interests/interesting-settings';
import type { TodaySettings } from '../../services/brief/today-settings';
import { loadViewsOrder, moveViewKey, saveViewsOrder } from '../../services/views-order';
import { activeBeat, foldersForActiveBeat, loadActiveBeatId, loadBeats, type Beat } from '../../services/beats/beats';
import type { Feed, FeedSort, Folder, SavedSearch, View } from '../../packages/core/types';
import type { MenuAnchor } from '../feed-menu/feed-menu';
import '../feed-list-menu/feed-list-menu';
import '../folder-menu/folder-menu';
import '../interesting-menu/interesting-menu';
import '../saved-search-menu/saved-search-menu';
import '../today-menu/today-menu';
import styles from './source-list.css?inline';
import {
    beatStrictnessAction,
    beatTodayPerFolderAction,
    createBeatAction,
    deleteBeatAction,
    renameBeatAction,
    selectBeatAction,
    toggleFolderAction,
} from './interaction/source-list-actions';
import { append, el } from './render/source-list-dom';
import {
    handleDragOver,
    handleDragStart,
    handleEndDrag,
    handleFeedMove,
    handleFolderReorder,
    resolveDropTarget,
    stopAutoScroll,
} from './interaction/source-list-drag';
import { folderFeedsFor, folderUnreadFor, interestingBadgeCap, uncategorizedFor } from './feeds/source-list-feeds';
import { filterIcon, type IconKind, icon, menuIcon, pinIcon } from './render/source-list-icons';
import {
    createMenus,
    createNav,
    createResizeHandle,
    createSidebar,
    renderHead,
    renderNav,
    type SourceListMenus,
    syncResizeHandle,
    updateMenus,
} from './render/source-list-render';
import { endResize, keyResize, moveResize, startResize } from './interaction/source-list-resize';
import { loadSidebarWidth, saveCollapsed, saveIgnoredFolders } from './render/source-list-settings';
import { initMenuState, initViewState, reflectAttribute, reloadSyncedSettings } from './feeds/source-list-state';

const HOVER_HIDE_DELAY_MS = 1500;

interface Library {
    folders: Folder[];
    feeds: Feed[];
    savedSearches: SavedSearch[];
}

function menuNodes(menus: SourceListMenus): HTMLElement[] {
    return [menus.feed, menus.folder, menus.savedSearch, menus.feedList, menus.today, menus.interesting];
}

/**
 * Vanilla custom element: reactive fields plus thin delegators. Rendering lives
 * in source-list-render.ts and source-list-nav.ts and builds DOM imperatively;
 * behavior lives in the sibling source-list-* modules, each receiving the
 * element as an explicitly typed host (`this as never`).
 */
export class SourceList extends HTMLElement implements ReactiveControllerHost {
    static styles = { cssText: styles };

    private _view: View = { kind: 'all' };
    get view(): View {
        return this._view;
    }
    set view(v: View) {
        this._view = v;
        this.paint();
    }
    declare autoHide: boolean;
    declare hover: boolean;
    declare collapsed: Record<string, boolean>;
    declare feedSort: FeedSort;
    declare hideReadByFolder: Record<string, boolean>;
    declare ignoredFolders: Record<string, boolean>;
    declare interestingShadow: Record<string, true>;
    declare interestingOrder: string[];
    declare viewsOrder: string[];
    declare feedListMenuOpen: boolean;
    declare feedListMenuAnchor: MenuAnchor | null;
    declare menuOpen: boolean;
    declare menuFeedId: string | null;
    declare menuAnchor: MenuAnchor | null;
    declare folderMenuOpen: boolean;
    declare folderMenuFolderId: string | null;
    declare folderMenuAnchor: MenuAnchor | null;
    declare savedSearchMenuOpen: boolean;
    declare savedSearchMenuId: string | null;
    declare savedSearchMenuAnchor: MenuAnchor | null;
    declare todayMenuOpen: boolean;
    declare todayMenuAnchor: MenuAnchor | null;
    declare interestingMenuOpen: boolean;
    declare interestingMenuAnchor: MenuAnchor | null;
    declare todaySettings: TodaySettings;

    private hideTimer: number | null = null;
    private dragging: { kind: 'folder' | 'feed' | 'savedSearch' | 'interesting' | 'view'; id: string } | null = null;
    private dragPosition: 'before' | 'after' | null = null;
    private dragTargetEl: HTMLElement | null = null;

    private readonly controllers = new Set<ReactiveController>();
    private changedProperties = new Map<string, unknown>();
    private updatePending = false;
    private updatePromise: Promise<boolean> = Promise.resolve(true);
    private resolveUpdate: ((value: boolean) => void) | null = null;

    private readonly sidebar: HTMLElement;
    private readonly head: HTMLElement;
    private readonly nav: HTMLElement;
    private readonly handle: HTMLElement;
    private readonly menus: SourceListMenus;

    feedListMenuTriggerId: string | null = null;
    menuTriggerFeedId: string | null = null;
    folderMenuTriggerId: string | null = null;
    savedSearchMenuTriggerId: string | null = null;

    /**
     * Current sidebar width, the source of truth for aria-valuenow. Kept as a
     * plain field rather than reactive state: a drag rewrites it on every
     * pointermove, and re-rendering the whole list that often would fight the
     * pointer capture. A paint reads it and the resize module writes the
     * attribute directly in between.
     */
    sidebarWidth = loadSidebarWidth();

    library = new QueryController<Library>(this, () => ({
        queryKey: libraryKey,
        queryFn: () => fetchLibrary(),
    }));

    constructor() {
        super();
        const shadow = this.attachShadow({ mode: 'open' });
        this.adoptStyles(shadow);
        // The sidebar chrome is built once so the resize handle keeps its
        // pointer capture across paints; only the head and nav contents churn.
        this.sidebar = createSidebar();
        this.head = el('div', 'sidebar-head');
        this.nav = createNav(this as never);
        this.handle = createResizeHandle(this as never);
        this.menus = createMenus(this as never);
        append(this.sidebar, this.head, this.nav, this.handle);
        append(shadow, this.sidebar, ...menuNodes(this.menus));
        initViewState(this);
        initMenuState(this);
    }

    private adoptStyles(shadow: ShadowRoot): void {
        const cssText = (this.constructor as typeof SourceList).styles.cssText;
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        shadow.adoptedStyleSheets = [sheet];
    }

    static get observedAttributes(): string[] {
        return ['auto-hide', 'hover'];
    }

    attributeChangedCallback(name: string, _oldValue: string | null, value: string | null): void {
        if (name === 'auto-hide') this.autoHide = value !== null;
        if (name === 'hover') this.hover = value !== null;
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
        this.resolveUpdate?.(true);
        this.resolveUpdate = null;
    }

    private paint(): void {
        const host = this as never;
        this.head.replaceChildren(renderHead(host));
        // A refetch can land mid-drag. Rebuilding the nav then would drop the
        // dragging and drag-over classes and the pointer's drop target, so the
        // nav waits for endDrag, which requests its own paint.
        const folders = foldersForActiveBeat(this.libraryData.folders);
        const uncategorized = activeBeat() ? [] : this.uncategorizedFeeds();
        if (this.dragging === null) {
            this.nav.replaceChildren(renderNav(host, folders, uncategorized));
        }
        syncResizeHandle(this.handle, host);
        updateMenus(this.menus, host, folders, this.menuFeed(), this.folderMenuFolder(), this.savedSearchMenuSearch());
    }

    private willUpdate(changed: Map<string, unknown>): void {
        if (changed.has('autoHide')) reflectAttribute(this, 'auto-hide', this.autoHide);
        if (changed.has('hover')) reflectAttribute(this, 'hover', this.hover);
    }

    connectedCallback(): void {
        this.style.setProperty('--sidebar-width', `${this.sidebarWidth}px`);
        reflectAttribute(this, 'auto-hide', this.autoHide);
        reflectAttribute(this, 'hover', this.hover);
        this.addEventListener('mouseenter', this.onHoverEnter);
        this.addEventListener('mouseleave', this.onHoverLeave);
        window.addEventListener('interesting-counts-changed', this.onInterestingCountsChanged);
        window.addEventListener('settings-synced', this.onSettingsSynced);
        window.addEventListener('beat-changed', this.onBeatChanged);
        for (const controller of this.controllers) controller.hostConnected?.();
        this.requestUpdate();
    }

    disconnectedCallback(): void {
        for (const controller of this.controllers) controller.hostDisconnected?.();
        window.removeEventListener('interesting-counts-changed', this.onInterestingCountsChanged);
        window.removeEventListener('settings-synced', this.onSettingsSynced);
        window.removeEventListener('beat-changed', this.onBeatChanged);
        this.removeEventListener('mouseenter', this.onHoverEnter);
        this.removeEventListener('mouseleave', this.onHoverLeave);
        if (this.hideTimer !== null) {
            clearTimeout(this.hideTimer);
            this.hideTimer = null;
        }
    }

    private get libraryData(): Library {
        return this.library.data ?? { folders: [], feeds: [], savedSearches: [] };
    }

    get totalUnread(): number {
        return this.libraryData.feeds.reduce((sum, f) => {
            const ignored = f.folderIds.some((fid) => this.ignoredFolders[fid]);
            return ignored ? sum : sum + f.unread;
        }, 0);
    }

    get beats(): Beat[] {
        return loadBeats();
    }

    get activeBeatId(): string | null {
        return loadActiveBeatId();
    }

    onBeatSelect(id: string | null): void {
        selectBeatAction(id);
    }

    onBeatCreate(): void {
        createBeatAction(this as never);
    }

    onBeatRename(): void {
        renameBeatAction();
    }

    onBeatDelete(): void {
        deleteBeatAction();
    }

    onBeatTodayPerFolder(perFolder: number | undefined): void {
        beatTodayPerFolderAction(perFolder);
    }

    onBeatStrictness(strictness: number | undefined): void {
        beatStrictnessAction(strictness);
    }

    private onBeatChanged = (): void => {
        this.requestUpdate();
    };

    private onInterestingCountsChanged = (): void => {
        this.requestUpdate();
    };

    private onSettingsSynced = (): void => {
        reloadSyncedSettings(this as never);
        this.requestUpdate();
    };

    private onHoverEnter = () => {
        if (this.hideTimer !== null) {
            clearTimeout(this.hideTimer);
            this.hideTimer = null;
        }
        this.hover = true;
    };

    private onHoverLeave = () => {
        if (this.hideTimer !== null) clearTimeout(this.hideTimer);
        this.hideTimer = window.setTimeout(() => {
            this.hideTimer = null;
            this.hover = false;
        }, HOVER_HIDE_DELAY_MS);
    };

    onResizeStart(e: PointerEvent) {
        startResize(this as never, e);
    }

    onResizeMove(e: PointerEvent) {
        moveResize(this as never, e);
    }

    onResizeKey(e: KeyboardEvent) {
        keyResize(this as never, e);
    }

    onResizeEnd(e: PointerEvent) {
        endResize(this as never, e);
    }

    icon(kind: IconKind) {
        return icon(kind);
    }

    pinIcon() {
        return pinIcon(this.autoHide);
    }

    filterIcon() {
        return filterIcon();
    }

    menuIcon() {
        return menuIcon();
    }

    folderUnread(folderId: string): number {
        return folderUnreadFor(this.libraryData.feeds, folderId);
    }

    interestingCount(folderId: string): number | undefined {
        const count = loadInterestingCount(folderId);
        if (count === undefined) return undefined;
        // Interesting is a subset of the folder's unread, and All skips ignored
        // folders. A stale cached count must never outnumber either one.
        return Math.min(count, interestingBadgeCap(this.libraryData.feeds, folderId, this.ignoredFolders));
    }

    folderFeeds(folderId: string): Feed[] {
        return folderFeedsFor(this.libraryData.feeds, folderId, this.feedSort, this.hideReadByFolder);
    }

    private uncategorizedFeeds(): Feed[] {
        return uncategorizedFor(this.libraryData.feeds, this.feedSort);
    }

    private menuFeed(): Feed | undefined {
        return this.libraryData.feeds.find((f) => f.id === this.menuFeedId);
    }

    private folderMenuFolder(): Folder | undefined {
        return this.libraryData.folders.find((f) => f.id === this.folderMenuFolderId);
    }

    private savedSearchMenuSearch(): SavedSearch | undefined {
        return this.libraryData.savedSearches.find((s) => s.id === this.savedSearchMenuId);
    }

    select(view: View) {
        navigate(view);
    }

    isActive(view: View): boolean {
        if (this.view.kind !== view.kind) return false;
        if (this.simpleKindActive()) return true;
        if (this.view.kind === 'search' && view.kind === 'search') return this.sameSearch(view);
        if (this.view.kind === 'folder' && view.kind === 'folder') return this.view.id === view.id;
        if (this.view.kind === 'interesting' && view.kind === 'interesting') return this.view.id === view.id;
        if (this.view.kind === 'feed' && view.kind === 'feed') return this.view.id === view.id;
        if (this.view.kind === 'board' && view.kind === 'board') return this.view.id === view.id;
        return false;
    }

    /** Kinds that are active on their own, with no id or section to compare. */
    private simpleKindActive(): boolean {
        return (
            this.view.kind === 'all' ||
            this.view.kind === 'brief' ||
            this.view.kind === 'today' ||
            this.view.kind === 'frontpage' ||
            this.view.kind === 'focus' ||
            this.view.kind === 'settings' ||
            this.view.kind === 'saved' ||
            this.view.kind === 'boards' ||
            this.view.kind === 'coverage' ||
            this.view.kind === 'health' ||
            this.view.kind === 'listen' ||
            this.view.kind === 'backgrounder'
        );
    }

    /** A saved search is active only when it is the one asked for; a plain search is not. */
    private sameSearch(view: { savedId?: string | undefined }): boolean {
        if (view.savedId) return this.view.kind === 'search' && this.view.savedId === view.savedId;
        if (this.view.kind === 'search' && this.view.savedId) return false;
        return true;
    }

    toggleFolder(id: string) {
        toggleFolderAction(this as never, id);
    }

    toggleIgnored(id: string) {
        const next = { ...this.ignoredFolders };
        if (next[id]) delete next[id];
        else next[id] = true;
        this.ignoredFolders = next;
        saveIgnoredFolders(next);
    }

    toggleInterestingSection() {
        this.collapsed = { ...this.collapsed, __interesting__: !this.collapsed['__interesting__'] };
        saveCollapsed(this.collapsed);
    }
    onDragStart(e: DragEvent, kind: 'folder' | 'feed' | 'savedSearch' | 'interesting' | 'view', id: string) {
        handleDragStart(this as never, e, kind, id);
    }

    onDragOver(e: DragEvent) {
        handleDragOver(this as never, e);
    }

    onDragLeave(e: DragEvent) {
        const nav = this.shadowRoot?.querySelector('.nav');
        const related = e.relatedTarget as Node | null;
        if (!nav || !nav.contains(related)) {
            stopAutoScroll();
            this.clearDragOver();
        }
    }

    private clearDragOver() {
        this.dragTargetEl?.classList.remove('drag-over', 'drop-before', 'drop-after');
        this.dragTargetEl = null;
        this.dragPosition = null;
    }

    async onDrop(e: DragEvent) {
        e.preventDefault();
        if (!this.dragging) return;
        const target = resolveDropTarget(this as never, e);
        const position = this.dragPosition;
        const overInteresting = this.dragTargetEl?.hasAttribute('data-interesting-id') === true;
        if (this.dragging.kind === 'folder') await this.applyFolderReorder(this.dragging.id, target, position);
        else if (this.dragging.kind === 'feed') await this.applyFeedMove(this.dragging.id, target);
        else if (this.dragging.kind === 'savedSearch') {
            if (!overInteresting) await this.applySavedSearchReorder(this.dragging.id, target.savedSearchId, position);
        } else if (this.dragging.kind === 'view') {
            if (!overInteresting) this.applyViewReorder(this.dragging.id, target.viewId, position);
        } else this.applyInterestingReorder(this.dragging.id, target.interestingId, position);
        this.endDrag();
    }

    private applyViewReorder(draggedId: string, targetId: string | null, position: 'before' | 'after' | null) {
        const current = this.viewsOrder ?? loadViewsOrder();
        const next = moveViewKey(current, draggedId, targetId, position);
        this.viewsOrder = next;
        saveViewsOrder(next);
    }

    private applyInterestingReorder(
        draggedId: string,
        targetId: string | null,
        position: 'before' | 'after' | null = 'before',
    ) {
        const current = orderedInterestingFolderIds(
            this.interestingShadow,
            this.libraryData.folders,
            this.interestingOrder,
        );
        const next = this.reorderInterestingIdsLocal(current, draggedId, targetId, position);
        this.interestingOrder = next;
        saveInterestingOrder(next);
    }

    private reorderInterestingIdsLocal(
        current: string[],
        draggedId: string,
        targetId: string | null,
        position: 'before' | 'after' | null = 'before',
    ): string[] {
        if (targetId === draggedId) return [...current];
        const ids = [...current];
        const from = ids.indexOf(draggedId);
        if (from < 0) return ids;
        ids.splice(from, 1);
        if (targetId) {
            const to = ids.indexOf(targetId);
            ids.splice(to < 0 ? ids.length : to + (position === 'after' ? 1 : 0), 0, draggedId);
        } else {
            ids.push(draggedId);
        }
        return ids;
    }

    onDragEnd() {
        this.endDrag();
    }

    private endDrag() {
        handleEndDrag(this as never);
        this.requestUpdate();
    }

    private async applyFolderReorder(
        folderId: string,
        target: { folderId: string | null },
        position: 'before' | 'after' | null,
    ) {
        await handleFolderReorder(this as never, folderId, target, position);
    }

    private async applyFeedMove(feedId: string, target: { folderId: string | null }) {
        await handleFeedMove(this as never, feedId, target);
    }

    private async applySavedSearchReorder(
        searchId: string,
        targetId: string | null,
        position: 'before' | 'after' | null,
    ) {
        const { handleSavedSearchReorder } = await import('./interaction/source-list-drag');
        await handleSavedSearchReorder(this as never, searchId, targetId, position);
    }

    onAddFeed() {
        requestAddFeed();
    }

    onRetryLibrary() {
        void queryClient.invalidateQueries({ queryKey: libraryKey });
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'source-list': SourceList;
    }
}

customElements.define('source-list', SourceList);
