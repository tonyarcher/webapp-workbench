import { ClipElement } from '../element';
import { element as make } from '../dom';
import { loadAutoAdvance } from '../../services/session-store';
import '../progress-sidebar/progress-sidebar';
import type { ProgressSidebar } from '../progress-sidebar/progress-sidebar';
import styles from './sidebar-shell.css?inline';

const PIN_KEY = 'cs-sidebar-pinned';
const WIDTH_KEY = 'cs-sidebar-width';
const MIN_WIDTH = 200;
const MAX_WIDTH = 520;
const DEFAULT_WIDTH = 280;
const KEY_STEP = 24;

function clampWidth(value: number): number {
    return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
}

function readPin(): boolean {
    try {
        return localStorage.getItem(PIN_KEY) === '1';
    } catch {
        return false;
    }
}

function savePin(pinned: boolean): void {
    try {
        localStorage.setItem(PIN_KEY, pinned ? '1' : '0');
    } catch {
        // ignore
    }
}

function readWidth(): number {
    try {
        const raw = Number(localStorage.getItem(WIDTH_KEY));
        return Number.isFinite(raw) && raw > 0 ? clampWidth(raw) : DEFAULT_WIDTH;
    } catch {
        return DEFAULT_WIDTH;
    }
}

function saveWidth(width: number): void {
    try {
        localStorage.setItem(WIDTH_KEY, String(clampWidth(width)));
    } catch {
        // ignore
    }
}

/**
 * Left-edge hover peek with pin and resize handle.
 * The host reads `pinned` and `width` to reflow content when pinned.
 */
export class SidebarShell extends ClipElement {
    static override styles = styles;

    private _pinned = false;
    private _open = false;
    private _width = DEFAULT_WIDTH;
    private dragStartX = 0;
    private dragStartWidth = DEFAULT_WIDTH;

    private drawer!: HTMLDivElement;
    private toggle!: HTMLButtonElement;
    private handle!: HTMLDivElement;
    private sidebar!: ProgressSidebar;

    constructor() {
        super();
        this.build();
    }

    get pinned(): boolean {
        return this._pinned;
    }
    get open(): boolean {
        return this._open;
    }
    get width(): number {
        return this._width;
    }
    get items(): ProgressSidebar['items'] {
        return this.sidebar.items;
    }
    get activeIndex(): number {
        return this.sidebar.activeIndex;
    }
    get maxSeen(): number {
        return this.sidebar.maxSeen;
    }
    set items(next: ProgressSidebar['items']) {
        this.sidebar.items = next;
    }
    set activeIndex(next: number) {
        this.sidebar.activeIndex = next;
    }
    set maxSeen(next: number) {
        this.sidebar.maxSeen = next;
    }
    set skippedCount(next: number) {
        this.sidebar.skippedCount = next;
    }
    set autoAdvance(next: boolean) {
        this.sidebar.autoAdvance = next;
    }

    private emitState(): void {
        this.dispatchEvent(
            new CustomEvent('sidebar-state', {
                detail: { pinned: this._pinned, open: this._open, width: this._width },
                bubbles: true,
                composed: true,
            }),
        );
    }

    private readonly onHoverEnter = (): void => {
        if (this._pinned) return;
        this._open = true;
        this.sync();
    };

    private readonly onHoverLeave = (): void => {
        if (this._pinned) return;
        this._open = false;
        this.sync();
    };

    private readonly onTogglePin = (): void => {
        this._pinned = !this._pinned;
        this._open = this._pinned;
        savePin(this._pinned);
        this.sync();
        this.emitState();
    };

    private readonly onPointerDown = (event: PointerEvent): void => {
        if (event.button !== 0) return;
        event.preventDefault();
        this.dragStartX = event.clientX;
        this.dragStartWidth = this._width;
        this.handle.setPointerCapture(event.pointerId);
    };

    private readonly onPointerMove = (event: PointerEvent): void => {
        if (!this.handle.hasPointerCapture(event.pointerId)) return;
        const width = clampWidth(this.dragStartWidth + (event.clientX - this.dragStartX));
        if (width === this._width) return;
        this._width = width;
        saveWidth(width);
        this.sync();
        this.emitState();
    };

    private readonly onPointerUp = (event: PointerEvent): void => {
        if (this.handle.hasPointerCapture(event.pointerId)) this.handle.releasePointerCapture(event.pointerId);
    };

    private readonly onHandleKey = (event: KeyboardEvent): void => {
        let next = this._width;
        if (event.key === 'ArrowRight') next += KEY_STEP;
        else if (event.key === 'ArrowLeft') next -= KEY_STEP;
        else return;
        event.preventDefault();
        this._width = clampWidth(next);
        saveWidth(this._width);
        this.sync();
        this.emitState();
    };

    override connectedCallback(): void {
        super.connectedCallback();
        this._pinned = readPin();
        this._open = this._pinned;
        this._width = readWidth();
        window.addEventListener('keydown', this.onWindowKeydown);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        window.removeEventListener('keydown', this.onWindowKeydown);
    }

    private readonly onWindowKeydown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape' && this._open && !this._pinned) {
            this._open = false;
            this.sync();
        }
    };

    protected override render(): void {
        this.sync();
    }

    private build(): void {
        const toggle = make('button', 'toggle', '☰');
        toggle.type = 'button';
        toggle.addEventListener('click', this.onTogglePin);

        const hoverZone = make('div', 'hover-zone');
        hoverZone.addEventListener('pointerenter', this.onHoverEnter);
        hoverZone.addEventListener('pointerleave', this.onHoverLeave);

        const sidebar = document.createElement('cs-progress-sidebar') as ProgressSidebar;
        sidebar.autoAdvance = loadAutoAdvance();

        const handle = make('div', 'handle');
        handle.setAttribute('role', 'separator');
        handle.setAttribute('aria-orientation', 'vertical');
        handle.setAttribute('aria-label', 'Resize list');
        handle.setAttribute('tabindex', '0');
        handle.title = 'Drag to resize';
        handle.addEventListener('pointerdown', this.onPointerDown);
        handle.addEventListener('pointermove', this.onPointerMove);
        handle.addEventListener('pointerup', this.onPointerUp);
        handle.addEventListener('pointercancel', this.onPointerUp);
        handle.addEventListener('keydown', this.onHandleKey);

        const drawer = make('div', 'drawer');
        drawer.addEventListener('pointerleave', this.onHoverLeave);
        drawer.append(sidebar, handle);

        this.setContent(hoverZone, toggle, drawer);
        this.toggle = toggle;
        this.handle = handle;
        this.drawer = drawer;
        this.sidebar = sidebar;
    }

    private sync(): void {
        this.drawer.classList.toggle('open', this._open);
        // progress-sidebar hides its Reverse control via `:host(:not(.open))`;
        // mirror the drawer state onto it so that rule tracks the slideout.
        this.sidebar.classList.toggle('open', this._open);
        this.drawer.style.setProperty('--sidebar-width', `${this._width}px`);
        this.toggle.setAttribute('aria-label', this._pinned ? 'Unpin list' : 'Pin list');
        this.toggle.setAttribute('aria-pressed', String(this._pinned));
        this.toggle.title = this._pinned ? 'Unpin list' : 'Pin list';
        this.handle.setAttribute('aria-valuenow', String(this._width));
        this.handle.setAttribute('aria-valuemin', String(MIN_WIDTH));
        this.handle.setAttribute('aria-valuemax', String(MAX_WIDTH));
    }
}

customElements.define('cs-sidebar-shell', SidebarShell);

declare global {
    interface HTMLElementTagNameMap {
        'cs-sidebar-shell': SidebarShell;
    }
}
