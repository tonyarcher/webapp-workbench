import { ClipElement } from '../element';
import { append, element as make } from '../dom';
import { toScrollItem } from '../../services/to-scroll-item';
import { resolveTiktokOEmbed, watchedOEmbedIndex } from '../../services/resolve-oembed';
import { loadAutoAdvance, saveAutoAdvance, saveProgress, saveSessionItems } from '../../services/session-store';
import type { ClipLink } from '../../types';
import type { ScrollItem, ScrollViewport } from 'vertical-scroll-component';
import 'vertical-scroll-component';
import '../progress-sidebar/progress-sidebar';
import type { ProgressSidebar } from '../progress-sidebar/progress-sidebar';
import styles from './watch-view.css?inline';

const MAX_OEMBED_ATTEMPTS = 3;

export class WatchView extends ClipElement {
    static override styles = styles;

    /** Set by the shell when a new list replaces this view: skip the teardown flush. */
    suppressTeardownSave = false;

    private _items: ClipLink[] = [];
    private _skippedCount = 0;
    private _startIndex = 0;
    private _startMaxSeen = 0;

    private links: ClipLink[] = [];
    private scrollItems: ScrollItem[] = [];
    private activeIndex = 0;
    private maxSeen = 0;
    private resetKey = '';
    private sidebarOpen = false;
    private _autoAdvance = false;

    private viewport: ScrollViewport | null = null;
    private prevItems: ClipLink[] = [];
    private resolving = new Set<string>();
    private resolveAttempts = new Map<string, number>();
    private resolveAbort: AbortController | null = null;
    private gridResolveAbort: AbortController | null = null;
    private listGen = 0;
    private progressTimer: ReturnType<typeof setTimeout> | null = null;
    private linksSaveTimer: ReturnType<typeof setTimeout> | null = null;

    private rendered = false;
    private rail!: HTMLButtonElement;
    private sidebar!: ProgressSidebar;
    private pinned = false;

    get items(): ClipLink[] {
        return this._items;
    }
    set items(next: ClipLink[]) {
        if (this._items === next) return;
        const old = this._items;
        this._items = next;
        this.invalidate('items', old);
    }

    get skippedCount(): number {
        return this._skippedCount;
    }
    set skippedCount(next: number) {
        if (this._skippedCount === next) return;
        const old = this._skippedCount;
        this._skippedCount = next;
        this.invalidate('skippedCount', old);
    }

    get startIndex(): number {
        return this._startIndex;
    }
    set startIndex(next: number) {
        if (this._startIndex === next) return;
        const old = this._startIndex;
        this._startIndex = next;
        this.invalidate('startIndex', old);
    }

    get startMaxSeen(): number {
        return this._startMaxSeen;
    }
    set startMaxSeen(next: number) {
        if (this._startMaxSeen === next) return;
        const old = this._startMaxSeen;
        this._startMaxSeen = next;
        this.invalidate('startMaxSeen', old);
    }

    protected override willUpdate(changed: ReadonlyMap<string, unknown>): void {
        if (changed.has('items')) {
            const items = this._items;
            if (items !== this.prevItems) {
                this.prevItems = items;
                this.links = items.map((link) => ({ ...link }));
                this.scrollItems = this.links.map((link, index) => toScrollItem(link, index, this.links.length));
                this.listGen += 1;
                this.resetKey = `${items[0]?.id ?? ''}:${items.length}:${this.listGen}`;
                this.activeIndex = this.startIndex;
                this.maxSeen = Math.max(this.startMaxSeen, this.startIndex);
                this.resolving.clear();
                this.resolveAttempts.clear();
                this.resolveWatched(this.activeIndex);
            }
        }
    }

    private shouldResolve(link: ClipLink | undefined): boolean {
        return (
            !!link &&
            (!link.pageUrl || !link.postedDate) &&
            link.provider !== 'instagram' &&
            !this.resolving.has(link.id) &&
            (this.resolveAttempts.get(link.id) ?? 0) < MAX_OEMBED_ATTEMPTS
        );
    }

    private applyOEmbed(linkId: string, info: Awaited<ReturnType<typeof resolveTiktokOEmbed>>): void {
        if (!info) {
            this.resolveAttempts.set(linkId, (this.resolveAttempts.get(linkId) ?? 0) + 1);
            return;
        }
        const itemIndex = this.links.findIndex((item) => item.id === linkId);
        if (itemIndex < 0) return;
        const current = this.links[itemIndex];
        if (current === undefined) return;
        const next: ClipLink = { ...current };
        if (info.author !== undefined) next.author = info.author;
        if (info.authorName !== undefined) next.authorName = info.authorName;
        if (info.title !== undefined) next.title = info.title;
        if (info.postedDate !== undefined) next.postedDate = info.postedDate;
        if (info.pageUrl !== undefined) next.pageUrl = info.pageUrl;
        if (info.thumbnailUrl !== undefined) next.thumbnailUrl = info.thumbnailUrl;
        const complete = next.pageUrl !== undefined && next.postedDate !== undefined;
        if (complete) {
            this.resolveAttempts.delete(linkId);
        } else {
            this.resolveAttempts.set(linkId, (this.resolveAttempts.get(linkId) ?? 0) + 1);
        }
        const links = this.links.slice();
        links[itemIndex] = next;
        this.links = links;
        const scrollItems = this.scrollItems.slice();
        scrollItems[itemIndex] = toScrollItem(next, itemIndex, links.length);
        this.scrollItems = scrollItems;
        this.invalidate('links', null);
        this.scheduleLinksSave();
    }

    private resolveOne(link: ClipLink, signal: AbortSignal | undefined, gen: number): void {
        this.resolving.add(link.id);
        void resolveTiktokOEmbed(link.id, signal)
            .then((info) => {
                this.resolving.delete(link.id);
                if (gen !== this.listGen || !this.isConnected) return;
                if (signal?.aborted) return;
                this.applyOEmbed(link.id, info);
            })
            .catch((err: unknown) => {
                this.resolving.delete(link.id);
                if (gen !== this.listGen || !this.isConnected) return;
                if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
                this.resolveAttempts.set(link.id, (this.resolveAttempts.get(link.id) ?? 0) + 1);
            });
    }

    private shouldResolveCard(link: ClipLink | undefined): boolean {
        return (
            !!link &&
            link.provider !== 'instagram' &&
            (!link.pageUrl || !link.postedDate || !link.thumbnailUrl) &&
            !this.resolving.has(link.id) &&
            (this.resolveAttempts.get(link.id) ?? 0) < MAX_OEMBED_ATTEMPTS
        );
    }

    /** Bounded, abortable metadata/thumbnail resolution for visible grid cards only. */
    public resolveGridRange(start: number, end: number, max: number): void {
        if (!this.gridResolveAbort) this.gridResolveAbort = new AbortController();
        let started = 0;
        for (let index = start; index < end && started < max; index += 1) {
            const link = this.links[index];
            if (!this.shouldResolveCard(link)) continue;
            this.resolveOne(link as ClipLink, this.gridResolveAbort.signal, this.listGen);
            started += 1;
        }
    }

    /** Abort in-flight probes and fetch only the clip on screen. */
    private resolveWatched(index: number): void {
        this.resolveAbort?.abort();
        this.resolveAbort = new AbortController();
        const target = watchedOEmbedIndex(index, this.links.length);
        if (target === null) return;
        const link = this.links[target];
        if (link === undefined || !this.shouldResolve(link)) return;
        this.resolveOne(link, this.resolveAbort.signal, this.listGen);
    }

    private readonly onActive = (event: Event): void => {
        const index = (event as CustomEvent<{ index: number }>).detail.index;
        this.activeIndex = index;
        this.maxSeen = Math.max(this.maxSeen, index);
        this.resolveWatched(index);
        this.scheduleProgress();
        this.invalidate('active', null);
    };

    private scheduleLinksSave(): void {
        if (!this.isConnected) return;
        if (this.linksSaveTimer !== null) clearTimeout(this.linksSaveTimer);
        const LINKS_SAVE_DEBOUNCE_MS = 400;
        this.linksSaveTimer = setTimeout(() => {
            this.linksSaveTimer = null;
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('links-enriched', {
                    detail: { items: this.links },
                    bubbles: true,
                    composed: true,
                }),
            );
        }, LINKS_SAVE_DEBOUNCE_MS);
    }

    private scheduleProgress(): void {
        if (!this.isConnected) return;
        if (this.progressTimer !== null) clearTimeout(this.progressTimer);
        const PROGRESS_DEBOUNCE_MS = 300;
        this.progressTimer = setTimeout(() => {
            this.progressTimer = null;
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('progress', {
                    detail: { index: this.activeIndex, maxSeen: this.maxSeen },
                    bubbles: true,
                    composed: true,
                }),
            );
        }, PROGRESS_DEBOUNCE_MS);
    }

    private readonly onJump = (event: Event): void => {
        this.viewport?.goToIndex((event as CustomEvent<{ index: number }>).detail.index);
    };

    private readonly onAutoAdvanceChange = (event: Event): void => {
        this._autoAdvance = (event as CustomEvent<{ enabled: boolean }>).detail.enabled;
        saveAutoAdvance(this._autoAdvance);
        this.invalidate('autoAdvance', null);
    };

    private readonly onBackdrop = (): void => {
        this.pinned = false;
        this.sidebarOpen = false;
        this.invalidate('sidebar', null);
    };

    private readonly onToggleSidebar = (): void => {
        this.pinned = !this.pinned;
        this.sidebarOpen = this.pinned;
        this.invalidate('sidebar', null);
    };

    private readonly onHoverEnter = (): void => {
        if (this.pinned) return;
        this.sidebarOpen = true;
        this.invalidate('sidebar', null);
    };

    private readonly onHoverLeave = (): void => {
        if (this.pinned) return;
        this.sidebarOpen = false;
        this.invalidate('sidebar', null);
    };

    private emitBackToGrid(): void {
        this.dispatchEvent(new CustomEvent('back-to-grid', { bubbles: true, composed: true }));
    }

    private readonly onNewList = (): void => {
        this.dispatchEvent(new CustomEvent('new-list', { bubbles: true, composed: true }));
    };

    override connectedCallback(): void {
        super.connectedCallback();
        this._autoAdvance = loadAutoAdvance();
        window.addEventListener('keydown', this.onWindowKeydown);
        window.addEventListener('pagehide', this.flushProgress);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        window.removeEventListener('keydown', this.onWindowKeydown);
        window.removeEventListener('pagehide', this.flushProgress);
        this.resolveAbort?.abort();
        this.resolveAbort = null;
        this.gridResolveAbort?.abort();
        this.gridResolveAbort = null;
        if (this.suppressTeardownSave) return;
        // Teardown flush writes straight to localStorage: dispatching a
        // bubbling event from a detached node reaches no parent listener,
        // so persist the pending cursor/items directly instead of dropping
        // the last debounced update (max 300-400ms stale otherwise).
        if (this.linksSaveTimer !== null) {
            clearTimeout(this.linksSaveTimer);
            this.linksSaveTimer = null;
            if (this.links.length > 0) saveSessionItems(this.links);
        }
        if (this.progressTimer !== null) {
            clearTimeout(this.progressTimer);
            this.progressTimer = null;
            saveProgress(this.activeIndex, this.maxSeen);
        }
    }

    private readonly flushProgress = (): void => {
        if (this.progressTimer !== null) {
            clearTimeout(this.progressTimer);
            this.progressTimer = null;
        }
        if (!this.isConnected) return;
        this.dispatchEvent(
            new CustomEvent('progress', {
                detail: { index: this.activeIndex, maxSeen: this.maxSeen },
                bubbles: true,
                composed: true,
            }),
        );
    };

    private readonly onWindowKeydown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape' && this.sidebarOpen) {
            this.sidebarOpen = false;
            this.invalidate('sidebar', null);
        }
    };

    protected override render(): void {
        if (!this.rendered) {
            this.build();
            this.rendered = true;
        }
        this.sync();
    }

    private build(): void {
        const watch = make('div', 'watch');
        const heading = make('h1', 'visually-hidden', 'Watch clips');

        const rail = make('button', 'rail-toggle', '☰');
        rail.type = 'button';
        rail.addEventListener('click', this.onToggleSidebar);

        const gridToggle = make('button', 'grid-toggle', '▦');
        gridToggle.type = 'button';
        gridToggle.setAttribute('aria-label', 'Switch to grid view');
        gridToggle.title = 'Switch to grid view';
        gridToggle.addEventListener('click', this.emitBackToGrid);

        const hoverZone = make('div', 'hover-zone');
        hoverZone.addEventListener('pointerenter', this.onHoverEnter);
        hoverZone.addEventListener('pointerleave', this.onHoverLeave);

        const sidebar = document.createElement('cs-progress-sidebar') as ProgressSidebar;
        sidebar.addEventListener('jump', this.onJump);
        sidebar.addEventListener('auto-advance-change', this.onAutoAdvanceChange);
        sidebar.addEventListener('new-list', this.onNewList);
        sidebar.addEventListener('close', this.onBackdrop);
        sidebar.addEventListener('pointerleave', this.onHoverLeave);

        const viewport = document.createElement('vsc-scroll-viewport') as ScrollViewport;
        viewport.setAttribute('label', 'Clips');
        viewport.addEventListener('active-index-change', this.onActive);

        append(watch, heading, rail, gridToggle, hoverZone, sidebar, viewport);
        this.rail = rail;
        this.sidebar = sidebar;
        this.viewport = viewport;
        this.setContent(watch);
    }

    /** Patch existing children; rebuilding them would remount the media viewport. */
    private sync(): void {
        this.rail.setAttribute('aria-label', this.sidebarOpen ? 'Close list' : 'Open list');
        this.rail.setAttribute('aria-expanded', String(this.sidebarOpen));
        this.sidebar.className = this.sidebarOpen ? 'sidebar open' : 'sidebar';
        this.sidebar.items = this.links;
        this.sidebar.activeIndex = this.activeIndex;
        this.sidebar.maxSeen = this.maxSeen;
        this.sidebar.skippedCount = this._skippedCount;
        this.sidebar.autoAdvance = this._autoAdvance;

        const viewport = this.viewport;
        if (viewport) {
            // These setters invalidate the viewport even for an identical
            // value. Assigning them on every render would make the viewport
            // re-apply startIndex and jump back to slide zero after a jump.
            if (viewport.items !== this.scrollItems) viewport.items = this.scrollItems;
            if (viewport.resetKey !== this.resetKey) viewport.resetKey = this.resetKey;
            if (viewport.startIndex !== this.startIndex) viewport.startIndex = this.startIndex;
            if (viewport.autoAdvance !== this._autoAdvance) viewport.autoAdvance = this._autoAdvance;
        }
    }
}

customElements.define('cs-watch-view', WatchView);

declare global {
    interface HTMLElementTagNameMap {
        'cs-watch-view': WatchView;
    }
}
