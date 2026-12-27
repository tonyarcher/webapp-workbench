import { ClipElement } from '../element';
import { append, element as make } from '../dom';
import type { ClipLink } from '../../types';
import styles from './progress-sidebar.css?inline';

// generated: static brand artwork shipped with the app; no user data.
const BRAND_SVG = `<svg class="brand-glyph" viewBox="0 0 64 64" role="img" aria-label="Clipstack"><rect width="64" height="64" rx="16" fill="#12131A"/><path d="M32 46L19.5 33.5C16.5 30.5 16.5 25.5 19.5 22.5C22.5 19.5 27.5 19.5 30.5 22.5L32 24L33.5 22.5C36.5 19.5 41.5 19.5 44.5 22.5C47.5 25.5 47.5 30.5 44.5 33.5L32 46Z" fill="#FF2E93"/><path d="M10 20V44" stroke="#3A3F58" stroke-width="3" stroke-linecap="round"/><path d="M10 16L6 22H14L10 16Z" fill="#00F0FF"/><circle cx="54" cy="20" r="2" fill="#3A3F58"/><circle cx="54" cy="32" r="2" fill="#3A3F58"/><circle cx="54" cy="44" r="2" fill="#3A3F58"/></svg>`;

export class ProgressSidebar extends ClipElement {
    static override styles = styles;

    private _items: ClipLink[] = [];
    private _activeIndex = 0;
    private _maxSeen = 0;
    private _skippedCount = 0;
    private _autoAdvance = false;

    private rendered = false;
    private renderedItems: ClipLink[] | null = null;
    private prevActiveIndex = -1;
    private count!: HTMLDivElement;
    private progressFill!: HTMLDivElement;
    private checkbox!: HTMLInputElement;
    private list!: HTMLOListElement;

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

    private emitNewList(): void {
        this.dispatchEvent(new CustomEvent('new-list', { bubbles: true, composed: true }));
    }

    private emitClose(): void {
        this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    }

    private emitReverse(): void {
        this.dispatchEvent(new CustomEvent('reverse', { bubbles: true, composed: true }));
    }

    private readonly onJump = (event: Event): void => {
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.row-button');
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
        close.setAttribute('aria-label', 'Close list');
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
        reverse.addEventListener('click', this.emitReverse);
        append(controls, label, reverse);

        const scroller = make('div', 'scroller');
        const list = make('ol', 'list');
        list.addEventListener('click', this.onJump);
        const toolbar = make('div', 'toolbar');
        const newList = make('button', 'new-list', 'New list');
        newList.addEventListener('click', this.emitNewList);
        toolbar.appendChild(newList);
        append(scroller, list, toolbar);

        append(sidebar, brand, count, track, controls, scroller);
        this.count = count;
        this.progressFill = fill;
        this.checkbox = checkbox;
        this.list = list;
        this.setContent(sidebar);
    }

    private sync(): void {
        const total = this._items.length;
        const PERCENT = 100;
        const progress = total > 0 ? ((this._activeIndex + 1) / total) * PERCENT : 0;
        const skipped = this._skippedCount > 0 ? ` · ${this._skippedCount} skipped` : '';
        this.count.textContent = `${this._activeIndex + 1} / ${total}${skipped}`;
        this.progressFill.style.width = `${progress}%`;
        this.checkbox.checked = this._autoAdvance;

        if (this._items !== this.renderedItems) {
            this.renderedItems = this._items;
            this.renderRows();
        }
        this.syncRows();

        if (this._activeIndex !== this.prevActiveIndex) {
            this.prevActiveIndex = this._activeIndex;
            const active = this.list.querySelector<HTMLElement>('[aria-current="true"]');
            if (active) {
                const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
                active.scrollIntoView({ block: 'nearest', behavior });
            }
        }
    }

    /** Keep only the day portion of an export timestamp (drop the time + zone). */
    private shorthandDate(date: string): string {
        return date.trim().split(/\s+/)[0] ?? date.trim();
    }

    private rowLabel(item: ClipLink): string {
        const user = item.author ? `@${item.author}` : null;
        const date = item.date ? this.shorthandDate(item.date) : null;
        if (date && user) return `${date} / ${user}`;
        if (date) return date;
        if (user) return user;
        return '';
    }

    private renderRows(): void {
        const rows = this._items.map((item, index) => {
            const row = make('li', 'row');
            const button = make('button', 'row-button');
            button.dataset['index'] = String(index);
            append(button, make('span', 'row-num', `#${index + 1}`), make('span', 'row-label', this.rowLabel(item)));
            row.appendChild(button);
            return row;
        });
        this.list.replaceChildren(...rows);
    }

    private syncRows(): void {
        const rows = this.list.querySelectorAll<HTMLLIElement>('li.row');
        rows.forEach((row, index) => {
            row.classList.toggle('active', index === this._activeIndex);
            row.classList.toggle('seen', index <= this._maxSeen);
            const button = row.querySelector('button');
            if (index === this._activeIndex) button?.setAttribute('aria-current', 'true');
            else button?.removeAttribute('aria-current');
        });
    }
}

customElements.define('cs-progress-sidebar', ProgressSidebar);

declare global {
    interface HTMLElementTagNameMap {
        'cs-progress-sidebar': ProgressSidebar;
    }
}
