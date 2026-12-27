import { ClipElement } from '../element';
import { append, element as make } from '../dom';
import { computeGridWindow } from '../../services/grid-window';
import { loadAutoAdvance, saveAutoAdvance } from '../../services/session-store';
import '../progress-sidebar/progress-sidebar';
import type { ProgressSidebar } from '../progress-sidebar/progress-sidebar';
import { safeUrl } from 'vertical-scroll-component';
import type { ClipLink } from '../../types';
import styles from './grid-view.css?inline';

const GRID_GAP_PX = 2;
const GRID_PADDING_PX = 2;
const DEFAULT_ROW_HEIGHT = 200;
const OVERSCAN_ROWS = 2;
const CARD_ASPECT_WIDTH = 3;
const CARD_ASPECT_HEIGHT = 4;
const SCROLL_RENDER_THROTTLE_MS = 80;
const MAX_VISIBLE_RESOLVES = 4;
const MAX_VIEWPORT_HEIGHT = 1600;

const THUMB_CACHE = 'clipstack-thumbs-v1';
const MAX_CACHED_THUMBS = 300;

async function cacheThumbnail(raw: string): Promise<void> {
    const url = safeUrl(raw);
    if (!url || typeof caches === 'undefined') return;
    try {
        const cache = await caches.open(THUMB_CACHE);
        if (await cache.match(url)) return;
        const response = await fetch(url);
        if (!response.ok || response.type === 'opaque') return;
        await cache.put(url, response);
        const keys = await cache.keys();
        if (keys.length > MAX_CACHED_THUMBS) {
            await Promise.all(keys.slice(0, keys.length - MAX_CACHED_THUMBS).map((key) => cache.delete(key)));
        }
    } catch {
        // Opaque/CORS/quota failures are non-fatal; HTTP cache still applies.
    }
}

/** Full-screen packed cards grid: windowed so offscreen thumbnails never load. */
export class GridView extends ClipElement {
    static override styles = styles;

    private _items: ClipLink[] = [];
    private _activeIndex = 0;
    private _maxSeen = 0;
    private _skippedCount = 0;
    private _autoAdvance = false;

    private rendered = false;
    private brokenThumbnails = new Set<string>();
    private lastWindowKey = '';
    private rangeStart = -1;
    private rangeEnd = -1;
    private scrollTimer: ReturnType<typeof setTimeout> | null = null;
    private scrollPending = false;
    private previousScrollTop = 0;
    private suppressScroll = false;

    private scroller!: HTMLDivElement;
    private padTop!: HTMLDivElement;
    private grid!: HTMLDivElement;
    private padBottom!: HTMLDivElement;
    private count!: HTMLDivElement;
    private progressFill!: HTMLDivElement;
    private checkbox!: HTMLInputElement;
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

    get activeIndex(): number {
        return this._activeIndex;
    }
    set activeIndex(next: number) {
        if (this._activeIndex === next) return;
        const old = this._activeIndex;
        this._activeIndex = next;
        this.invalidate('activeIndex', old);
    }

    get maxSeen(): number {
        return this._maxSeen;
    }
    set maxSeen(next: number) {
        if (this._maxSeen === next) return;
        const old = this._maxSeen;
        this._maxSeen = next;
        this.invalidate('maxSeen', old);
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

    get autoAdvance(): boolean {
        return this._autoAdvance;
    }
    set autoAdvance(next: boolean) {
        if (this._autoAdvance === next) return;
        const old = this._autoAdvance;
        this._autoAdvance = next;
        this.invalidate('autoAdvance', old);
    }

    private emitOpenClip(index: number): void {
        this.dispatchEvent(new CustomEvent('open-clip', { detail: { index }, bubbles: true, composed: true }));
    }

    private emitNewList(): void {
        this.dispatchEvent(new CustomEvent('new-list', { bubbles: true, composed: true }));
    }

    private emitReverse(): void {
        this.dispatchEvent(new CustomEvent('reverse', { bubbles: true, composed: true }));
    }

    private readonly onToggleSidebar = (): void => {
        this.pinned = !this.pinned;
        this.syncSidebar();
    };

    private readonly onHoverEnter = (): void => {
        if (this.pinned) return;
        this.syncSidebar(true);
    };

    private readonly onHoverLeave = (): void => {
        if (this.pinned) return;
        this.syncSidebar(false);
    };

    private readonly onCloseSidebar = (): void => {
        this.pinned = false;
        this.syncSidebar(false);
    };

    /** Left list click highlights the corresponding tile without leaving the grid. */
    private readonly onSidebarJump = (event: Event): void => {
        const index = (event as CustomEvent<{ index: number }>).detail.index;
        this._activeIndex = index;
        this.lastWindowKey = '';
        this.sync();
        this.revealActive();
        this.dispatchEvent(new CustomEvent('grid-highlight', { detail: { index }, bubbles: true, composed: true }));
    };

    private sidebarWrap!: HTMLDivElement;

    private syncSidebar(open = this.pinned): void {
        this.sidebarWrap.className = `grid-sidebar${open ? ' open' : ''}`;
        this.sidebar.items = this._items;
        this.sidebar.activeIndex = this._activeIndex;
        this.sidebar.maxSeen = this._maxSeen;
        this.sidebar.skippedCount = this._skippedCount;
        this.sidebar.autoAdvance = this._autoAdvance;
    }

    private readonly onAutoAdvanceChange = (event: Event): void => {
        const enabled = (event.target as HTMLInputElement).checked;
        this._autoAdvance = enabled;
        saveAutoAdvance(enabled);
        this.dispatchEvent(
            new CustomEvent('auto-advance-change', {
                detail: { enabled },
                bubbles: true,
                composed: true,
            }),
        );
    };

    private readonly onGridClick = (event: Event): void => {
        const card = (event.target as HTMLElement).closest<HTMLButtonElement>('.card');
        if (!card) return;
        const index = Number(card.dataset['index']);
        if (!Number.isNaN(index)) this.emitOpenClip(index);
    };

    private readonly onImageError = (event: Event): void => {
        const image = event.target as HTMLImageElement | null;
        if (!image || !image.classList.contains('card-thumb')) return;
        const source = image.getAttribute('src');
        if (source) this.brokenThumbnails.add(source);
        const card = image.closest<HTMLElement>('.card');
        if (card) {
            card.classList.remove('has-thumb');
            card.classList.add('no-thumb');
        }
        image.remove();
    };

    private readonly onScroll = (): void => {
        if (this.suppressScroll || !this.isConnected) return;
        if (this.scroller.scrollTop === this.previousScrollTop) return;
        this.previousScrollTop = this.scroller.scrollTop;
        if (this.scrollTimer !== null) return;
        this.scrollPending = true;
        this.scrollTimer = setTimeout(() => {
            this.scrollTimer = null;
            if (!this.isConnected || !this.scrollPending) return;
            this.scrollPending = false;
            this.renderGrid();
        }, SCROLL_RENDER_THROTTLE_MS);
    };

    /** Public for deterministic tests; scroll events use the same throttled path. */
    public flushScroll(): void {
        this.cancelScrollRender();
        this.renderGrid();
    }

    override connectedCallback(): void {
        super.connectedCallback();
        this._autoAdvance = loadAutoAdvance();
        window.addEventListener('resize', this.onResize);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        window.removeEventListener('resize', this.onResize);
        this.cancelScrollRender();
    }

    private readonly onResize = (): void => {
        this.lastWindowKey = '';
        this.renderGrid();
    };

    private cancelScrollRender(): void {
        if (this.scrollTimer !== null) clearTimeout(this.scrollTimer);
        this.scrollTimer = null;
        this.scrollPending = false;
    }

    protected override render(): void {
        if (!this.rendered) {
            this.build();
            this.rendered = true;
        }
        this.sync();
    }

    private build(): void {
        const shell = make('div', 'grid-shell');
        const header = make('header', 'header');
        const title = make('h1', 'title', 'Clipstack');
        const toggle = make('button', 'rail-toggle', '☰');
        toggle.type = 'button';
        toggle.setAttribute('aria-label', 'Pin list');
        toggle.addEventListener('click', this.onToggleSidebar);
        this.count = make('div', 'count');
        const reverse = make('button', 'grid-action reverse', 'Reverse');
        reverse.type = 'button';
        reverse.addEventListener('click', this.emitReverse);
        const newList = make('button', 'grid-action new-list', 'New list');
        newList.type = 'button';
        newList.addEventListener('click', this.emitNewList);
        append(header, toggle, title, this.count, reverse, newList);

        const track = make('div', 'progress-track');
        const fill = make('div', 'progress-fill');
        track.appendChild(fill);

        const controls = make('div', 'controls');
        const label = make('label', 'auto-advance');
        const checkbox = make('input');
        checkbox.type = 'checkbox';
        checkbox.addEventListener('change', this.onAutoAdvanceChange);
        append(label, checkbox, document.createTextNode('Auto-advance'));
        append(controls, label);

        const body = make('div', 'grid-body');
        const hoverZone = make('div', 'hover-zone');
        hoverZone.addEventListener('pointerenter', this.onHoverEnter);
        hoverZone.addEventListener('pointerleave', this.onHoverLeave);

        const sidebar = document.createElement('cs-progress-sidebar') as ProgressSidebar;
        sidebar.addEventListener('close', this.onCloseSidebar);
        sidebar.addEventListener('jump', this.onSidebarJump);
        sidebar.addEventListener('auto-advance-change', this.onAutoAdvanceChange);
        sidebar.addEventListener('new-list', this.emitNewList);
        sidebar.addEventListener('reverse', this.emitReverse);
        const sidebarWrap = make('div', 'grid-sidebar');
        sidebarWrap.appendChild(sidebar);
        body.append(hoverZone, sidebarWrap);
        this.sidebarWrap = sidebarWrap;
        this.sidebar = sidebar;
        const scroller = make('div', 'scroller');
        scroller.addEventListener('scroll', this.onScroll, { passive: true });
        const padTop = make('div', 'grid-pad');
        const grid = make('div', 'grid');
        grid.setAttribute('role', 'list');
        grid.setAttribute('aria-label', 'Clips');
        grid.addEventListener('click', this.onGridClick);
        grid.addEventListener('error', this.onImageError, true);
        const padBottom = make('div', 'grid-pad');
        append(scroller, padTop, grid, padBottom);
        append(body, scroller);
        append(shell, header, track, controls, body);

        this.progressFill = fill;
        this.checkbox = checkbox;
        this.scroller = scroller;
        this.padTop = padTop;
        this.grid = grid;
        this.padBottom = padBottom;
        this.setContent(shell);
    }

    private sync(): void {
        const total = this._items.length;
        const PERCENT = 100;
        const progress = total > 0 ? ((this._activeIndex + 1) / total) * PERCENT : 0;
        const skipped = this._skippedCount > 0 ? ` · ${this._skippedCount} skipped` : '';
        this.count.textContent = `${total > 0 ? this._activeIndex + 1 : 0} / ${total}${skipped}`;
        this.progressFill.style.width = `${progress}%`;
        this.checkbox.checked = this._autoAdvance;
        this.syncSidebar();
        this.renderGrid();
    }

    private viewWidth(): number {
        return this.scroller.clientWidth || this.getBoundingClientRect().width || 600;
    }

    private columns(): number {
        const width = this.viewWidth();
        if (width >= 1100) return 6;
        if (width >= 720) return 5;
        if (width >= 520) return 4;
        return 3;
    }

    private rowHeight(columns: number): number {
        const width = this.viewWidth();
        if (width <= 0 || !Number.isFinite(width)) return DEFAULT_ROW_HEIGHT;
        const columnWidth = (width - GRID_PADDING_PX * 2 - GRID_GAP_PX * (columns - 1)) / columns;
        if (columnWidth <= 0) return DEFAULT_ROW_HEIGHT;
        return Math.ceil((columnWidth * CARD_ASPECT_HEIGHT) / CARD_ASPECT_WIDTH + GRID_GAP_PX);
    }

    /** Scroll the highlighted tile into view on return from single-video view. */
    revealActive(): void {
        if (this._items.length === 0) return;
        const columns = this.columns();
        const rowHeight = this.rowHeight(columns);
        const row = Math.floor(this._activeIndex / columns);
        const top = Math.max(0, row * rowHeight - this.scroller.clientHeight / 3);
        this.suppressScroll = true;
        this.scroller.scrollTop = top;
        this.previousScrollTop = top;
        queueMicrotask(() => {
            this.suppressScroll = false;
            this.previousScrollTop = this.scroller.scrollTop;
        });
        this.lastWindowKey = '';
        this.renderGrid();
    }

    private shorthandDate(date: string): string {
        return date.trim().split(/\s+/)[0] ?? date.trim();
    }

    private rowLabel(item: ClipLink): string {
        const user = item.author ? `@${item.author}` : null;
        const date = item.postedDate ?? item.date;
        const shortDate = date ? this.shorthandDate(date) : null;
        if (shortDate && user) return `${user} · ${shortDate}`;
        if (user) return user;
        if (shortDate) return shortDate;
        return `#${item.id.slice(0, 8)}`;
    }

    private thumbnailUrl(item: ClipLink): string | null {
        if (!item.thumbnailUrl) return null;
        const safe = safeUrl(item.thumbnailUrl);
        if (!safe || this.brokenThumbnails.has(safe)) return null;
        return safe;
    }

    private renderGrid(): void {
        const total = this._items.length;
        const columns = this.columns();
        this.grid.style.setProperty('--grid-cols', String(columns));
        const rowHeight = this.rowHeight(columns);
        const gridWindow = computeGridWindow({
            total,
            columns,
            rowHeight,
            scrollTop: this.scroller.scrollTop,
            viewportHeight: Math.min(
                this.scroller.clientHeight || window.innerHeight || DEFAULT_ROW_HEIGHT * 3,
                MAX_VIEWPORT_HEIGHT,
            ),
            overscanRows: OVERSCAN_ROWS,
        });

        this.padTop.style.height = `${gridWindow.padTop}px`;
        this.padBottom.style.height = `${gridWindow.padBottom}px`;

        const rangeChanged = gridWindow.start !== this.rangeStart || gridWindow.end !== this.rangeEnd;
        if (rangeChanged) {
            this.rangeStart = gridWindow.start;
            this.rangeEnd = gridWindow.end;
            this.dispatchEvent(
                new CustomEvent('visible-range', {
                    detail: { start: gridWindow.start, end: gridWindow.end, max: MAX_VISIBLE_RESOLVES },
                    bubbles: true,
                    composed: true,
                }),
            );
        }

        const key = `${gridWindow.start}:${gridWindow.end}:${columns}:${this._activeIndex}:${this._maxSeen}:${total}:${this.brokenThumbnails.size}`;
        if (key === this.lastWindowKey) return;
        this.lastWindowKey = key;

        const cards: HTMLButtonElement[] = [];
        for (let index = gridWindow.start; index < gridWindow.end; index += 1) {
            const item = this._items[index];
            if (!item) continue;
            cards.push(this.renderCard(item, index));
        }
        this.grid.replaceChildren(...cards);
    }

    private renderCard(item: ClipLink, index: number): HTMLButtonElement {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'card';
        card.dataset['index'] = String(index);
        card.setAttribute('role', 'listitem');
        card.setAttribute('aria-label', `Open clip ${index + 1}: ${this.rowLabel(item)}`);
        if (index === this._activeIndex) {
            card.classList.add('active');
            card.setAttribute('aria-current', 'true');
        }
        if (index <= this._maxSeen) card.classList.add('seen');

        const thumb = this.thumbnailUrl(item);
        if (thumb) {
            card.classList.add('has-thumb');
            const image = document.createElement('img');
            image.className = 'card-thumb';
            image.alt = '';
            image.loading = 'lazy';
            image.decoding = 'async';
            image.addEventListener(
                'load',
                () => {
                    const src = image.getAttribute('src');
                    if (src) void cacheThumbnail(src);
                },
                { once: true },
            );
            image.src = thumb;
            card.appendChild(image);
        } else {
            card.classList.add('no-thumb');
            const fallback = make('div', 'card-fallback');
            const author = make('div', 'card-fallback-author', item.author ? `@${item.author}` : `Clip ${index + 1}`);
            const date = item.postedDate ?? item.date;
            const meta = make('div', 'card-fallback-meta', date ? this.shorthandDate(date) : item.id.slice(0, 10));
            append(fallback, author, meta);
            card.appendChild(fallback);
        }

        const overlay = make('div', 'card-overlay');
        append(overlay, make('span', 'card-index', `#${index + 1}`), make('span', 'card-label', this.rowLabel(item)));
        card.appendChild(overlay);
        return card;
    }
}

customElements.define('cs-grid-view', GridView);

declare global {
    interface HTMLElementTagNameMap {
        'cs-grid-view': GridView;
    }
}
