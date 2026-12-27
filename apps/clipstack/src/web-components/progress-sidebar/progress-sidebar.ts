import { ClipElement } from '../element';
import { append, element as make } from '../dom';
import { computeGridWindow } from '../../services/grid-window';
import { safeUrl } from 'vertical-scroll-component';
import type { ClipLink } from '../../types';
import styles from './progress-sidebar.css?inline';

// generated: static brand artwork shipped with the app; no user data.
const BRAND_SVG = `<svg class="brand-glyph" viewBox="0 0 64 64" role="img" aria-label="Clipstack"><rect width="64" height="64" rx="16" fill="#12131A"/><path d="M32 46L19.5 33.5C16.5 30.5 16.5 25.5 19.5 22.5C22.5 19.5 27.5 19.5 30.5 22.5L32 24L33.5 22.5C36.5 19.5 41.5 19.5 44.5 22.5C47.5 25.5 47.5 30.5 44.5 33.5L32 46Z" fill="#FF2E93"/><path d="M10 20V44" stroke="#3A3F58" stroke-width="3" stroke-linecap="round"/><path d="M10 16L6 22H14L10 16Z" fill="#00F0FF"/><circle cx="54" cy="20" r="2" fill="#3A3F58"/><circle cx="54" cy="32" r="2" fill="#3A3F58"/><circle cx="54" cy="44" r="2" fill="#3A3F58"/></svg>`;

const GRID_COLUMNS = 3;
const GRID_GAP_PX = 2;
const GRID_PADDING_PX = 2;
const DEFAULT_ROW_HEIGHT = 160;
const OVERSCAN_ROWS = 2;
const CARD_ASPECT_WIDTH = 3;
const CARD_ASPECT_HEIGHT = 4;
const THUMB_CACHE = 'clipstack-thumbs-v1';
const MAX_CACHED_THUMBS = 300;

async function cacheThumbnail(raw: string): Promise<void> {
    // safeUrl already restricts to http(s); keep this guard for direct calls.
    const url = safeUrl(raw);
    if (!url || typeof caches === 'undefined') return;
    try {
        const cache = await caches.open(THUMB_CACHE);
        const hit = await cache.match(url);
        if (hit) return;
        const response = await fetch(url);
        if (!response.ok || response.type === 'opaque') return;
        await cache.put(url, response);
        const keys = await cache.keys();
        if (keys.length > MAX_CACHED_THUMBS) {
            await Promise.all(keys.slice(0, keys.length - MAX_CACHED_THUMBS).map((key) => cache.delete(key)));
        }
    } catch {
        // Ignore opaque/CORS/quota failures; HTTP cache still applies when allowed.
    }
}

export class ProgressSidebar extends ClipElement {
    static override styles = styles;

    private _items: ClipLink[] = [];
    private _activeIndex = 0;
    private _maxSeen = 0;
    private _skippedCount = 0;
    private _autoAdvance = false;
    private _open = false;

    private rendered = false;
    private prevActiveIndex = -1;
    private brokenThumbnails = new Set<string>();
    private count!: HTMLDivElement;
    private progressFill!: HTMLDivElement;
    private checkbox!: HTMLInputElement;
    private scroller!: HTMLDivElement;
    private padTop!: HTMLDivElement;
    private grid!: HTMLDivElement;
    private padBottom!: HTMLDivElement;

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

    get open(): boolean {
        return this._open;
    }
    set open(next: boolean) {
        if (this._open === next) return;
        const old = this._open;
        this._open = next;
        this.lastWindowKey = '';
        this.lastRangeKey = '';
        this.invalidate('open', old);
    }

    private emitNewList = (): void => {
        this.dispatchEvent(new CustomEvent('new-list', { bubbles: true, composed: true }));
    };

    private emitClose = (): void => {
        this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    };

    private emitReverse = (): void => {
        this.dispatchEvent(new CustomEvent('reverse', { bubbles: true, composed: true }));
    };

    private readonly onJump = (event: Event): void => {
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.card');
        if (!button) return;
        const index = Number(button.dataset['index']);
        if (Number.isNaN(index)) return;
        this.dispatchEvent(new CustomEvent('jump', { detail: { index }, bubbles: true, composed: true }));
    };

    private readonly onAutoAdvanceChange = (event: Event): void => {
        const input = event.target as HTMLInputElement;
        this.dispatchEvent(
            new CustomEvent('auto-advance-change', {
                detail: { enabled: input.checked },
                bubbles: true,
                composed: true,
            }),
        );
    };

    private readonly onScroll = (): void => {
        this.renderGrid();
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

    protected override render(): void {
        if (!this.rendered) {
            this.build();
            this.rendered = true;
        }
        this.sync();
    }

    private build(): void {
        const sidebar = make('div', 'sidebar');

        const brand = make('div', 'brand');
        brand.innerHTML = BRAND_SVG;
        const brandName = make('span', 'brand-name', 'Clipstack');
        const close = make('button', 'close', '✕');
        close.type = 'button';
        close.setAttribute('aria-label', 'Close grid');
        close.addEventListener('click', this.emitClose);
        append(brand, brandName, close);

        const count = make('div', 'count');
        const track = make('div', 'progress-track');
        const fill = make('div', 'progress-fill');
        track.appendChild(fill);

        const controls = make('div', 'controls');
        const label = make('label', 'auto-advance');
        const checkbox = make('input');
        checkbox.type = 'checkbox';
        checkbox.addEventListener('change', this.onAutoAdvanceChange);
        append(label, checkbox, document.createTextNode('Auto-advance'));
        const reverse = make('button', 'reverse', 'Reverse');
        reverse.type = 'button';
        reverse.addEventListener('click', this.emitReverse);
        append(controls, label, reverse);

        const scroller = make('div', 'scroller');
        scroller.addEventListener('scroll', this.onScroll, { passive: true });
        const padTop = make('div', 'grid-pad');
        const grid = make('div', 'grid');
        grid.setAttribute('role', 'list');
        grid.setAttribute('aria-label', 'Clips');
        grid.addEventListener('click', this.onJump);
        grid.addEventListener('error', this.onImageError, true);
        const padBottom = make('div', 'grid-pad');
        append(scroller, padTop, grid, padBottom);

        const toolbar = make('div', 'toolbar');
        const newList = make('button', 'new-list', 'New list');
        newList.type = 'button';
        newList.addEventListener('click', this.emitNewList);
        toolbar.appendChild(newList);

        append(sidebar, brand, count, track, controls, scroller, toolbar);
        this.count = count;
        this.progressFill = fill;
        this.checkbox = checkbox;
        this.scroller = scroller;
        this.padTop = padTop;
        this.grid = grid;
        this.padBottom = padBottom;
        this.setContent(sidebar);
    }

    private sync(): void {
        const total = this._items.length;
        const PERCENT = 100;
        const progress = total > 0 ? ((this._activeIndex + 1) / total) * PERCENT : 0;
        const skipped = this._skippedCount > 0 ? ` · ${this._skippedCount} skipped` : '';
        this.count.textContent = `${total > 0 ? this._activeIndex + 1 : 0} / ${total}${skipped}`;
        this.progressFill.style.width = `${progress}%`;
        this.checkbox.checked = this._autoAdvance;

        this.renderGrid();

        if (this._activeIndex !== this.prevActiveIndex) {
            this.prevActiveIndex = this._activeIndex;
            if (this._open) this.scrollActiveIntoView();
        }
    }

    private rowHeight(): number {
        const width = this.scroller.clientWidth;
        if (width <= 0) return DEFAULT_ROW_HEIGHT;
        const gridWidth = Math.max(0, width - GRID_PADDING_PX * 2);
        const columnWidth = (gridWidth - GRID_GAP_PX * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
        if (columnWidth <= 0) return DEFAULT_ROW_HEIGHT;
        const tileHeight = (columnWidth * CARD_ASPECT_HEIGHT) / CARD_ASPECT_WIDTH;
        return Math.ceil(tileHeight + GRID_GAP_PX);
    }

    private scrollActiveIntoView(): void {
        if (this._items.length === 0) return;
        const rowHeight = this.rowHeight();
        const row = Math.floor(this._activeIndex / GRID_COLUMNS);
        const top = row * rowHeight;
        const bottom = top + rowHeight;
        const viewTop = this.scroller.scrollTop;
        const viewBottom = viewTop + this.scroller.clientHeight;
        if (top < viewTop || bottom > viewBottom) {
            const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
            this.scroller.scrollTo({ top: Math.max(0, top - rowHeight), behavior });
        }
    }

    /** Keep only the day portion of an export timestamp (drop the time + zone). */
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
        // Optional grid: never load thumbnails until the grid is opened.
        if (!this._open) return null;
        if (!item.thumbnailUrl) return null;
        const safe = safeUrl(item.thumbnailUrl);
        if (!safe) return null;
        if (this.brokenThumbnails.has(safe)) return null;
        return safe;
    }

    private lastWindowKey = '';
    private lastRangeKey = '';

    private renderGrid(): void {
        const total = this._items.length;
        const rowHeight = this.rowHeight();
        const window = computeGridWindow({
            total,
            columns: GRID_COLUMNS,
            rowHeight,
            scrollTop: this.scroller.scrollTop,
            viewportHeight: this.scroller.clientHeight || DEFAULT_ROW_HEIGHT * 3,
            overscanRows: OVERSCAN_ROWS,
        });

        this.padTop.style.height = `${window.padTop}px`;
        this.padBottom.style.height = `${window.padBottom}px`;

        const rangeKey = `${window.start}:${window.end}`;
        if (this._open && rangeKey !== this.lastRangeKey) {
            this.lastRangeKey = rangeKey;
            this.dispatchEvent(
                new CustomEvent('visible-range', {
                    detail: { start: window.start, end: window.end },
                    bubbles: true,
                    composed: true,
                }),
            );
        }

        const key = `${this._open}:${window.start}:${window.end}:${this._activeIndex}:${this._maxSeen}:${total}:${this.brokenThumbnails.size}`;
        if (key === this.lastWindowKey) return;
        this.lastWindowKey = key;

        const cards: HTMLButtonElement[] = [];
        for (let index = window.start; index < window.end; index += 1) {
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
        const badge = make('span', 'card-index', `#${index + 1}`);
        const label = make('span', 'card-label', this.rowLabel(item));
        append(overlay, badge, label);
        card.appendChild(overlay);

        return card;
    }
}

customElements.define('cs-progress-sidebar', ProgressSidebar);

declare global {
    interface HTMLElementTagNameMap {
        'cs-progress-sidebar': ProgressSidebar;
    }
}
