import { VscElement } from '../element';
import type { ScrollItem } from '../types';
import type { ScrollSlide } from './scroll-slide';
import { classifyScrollItem } from '../media/media';
import { embedProviderForUrl } from '../embeds';
import { renderChrome, renderSlides, renderState, SLIDE_WINDOW } from './scroll-viewport-render';

import styles from './scroll-viewport.css?inline';

const EASE_EXPONENT = 3;
const SCROLL_SETTLE_MS = 150;

const WHEEL_THRESHOLD_PX = 40;
const WHEEL_COOLDOWN_MS = 900;
const PREFETCH_LOOKAHEAD = 3;
const DRAG_THRESHOLD_PX = 40;

export class ScrollViewport extends VscElement {
    static override styles = styles;
    static override observedAttributes = ['label'];

    private _items: ScrollItem[] = [];
    private _loading = false;
    private _error: string | null = null;
    private _resetKey = '';
    private _startIndex = 0;
    private _autoAdvance = false;
    private _label = '';

    private _activeIndex = 0;
    private _dragging = false;
    private _playing = false;

    private viewport: HTMLElement | null = null;
    private chromeEl: HTMLElement | null = null;
    private wheelDelta = 0;
    private lastWheelMove = 0;
    private dragStartY = 0;
    private dragDelta = 0;
    private scrollRaf: number | null = null;
    private scrollTimer: ReturnType<typeof setTimeout> | null = null;
    private prevResetKey = '';
    private navIndex = 0;
    private pendingStart: number | null = null;
    private needsPosition = false;
    private renderedMode = '';
    private renderedCount = -1;

    get items(): ScrollItem[] {
        return this._items;
    }
    set items(next: ScrollItem[]) {
        const old = this._items;
        this._items = next;
        this.invalidate('items', old);
    }

    get loading(): boolean {
        return this._loading;
    }
    set loading(next: boolean) {
        const old = this._loading;
        this._loading = next;
        this.invalidate('loading', old);
    }

    get error(): string | null {
        return this._error;
    }
    set error(next: string | null) {
        const old = this._error;
        this._error = next;
        this.invalidate('error', old);
    }

    get resetKey(): string {
        return this._resetKey;
    }
    set resetKey(next: string) {
        const old = this._resetKey;
        this._resetKey = next;
        this.invalidate('resetKey', old);
    }

    get startIndex(): number {
        return this._startIndex;
    }
    set startIndex(next: number) {
        const old = this._startIndex;
        this._startIndex = next;
        this.invalidate('startIndex', old);
    }

    get autoAdvance(): boolean {
        return this._autoAdvance;
    }
    set autoAdvance(next: boolean) {
        const old = this._autoAdvance;
        this._autoAdvance = next;
        this.invalidate('autoAdvance', old);
    }

    get label(): string {
        return this._label;
    }
    set label(next: string) {
        const old = this._label;
        this._label = next;
        this.invalidate('label', old);
    }

    get activeIndex(): number {
        return this._activeIndex;
    }
    get dragging(): boolean {
        return this._dragging;
    }
    get playing(): boolean {
        return this._playing;
    }
    set playing(next: boolean) {
        if (this._playing === next) return;
        const old = this._playing;
        this._playing = next;
        this.invalidate('playing', old);
    }

    attributeChangedCallback(name: string, _old: string | null, next: string | null): void {
        if (name === 'label') this.label = next ?? '';
    }

    override connectedCallback(): void {
        super.connectedCallback();
        window.addEventListener('keydown', this.onWindowKeydown);
        this.addEventListener('wheel', this.onWheel, { passive: false });
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        window.removeEventListener('keydown', this.onWindowKeydown);
        this.removeEventListener('wheel', this.onWheel);
        window.removeEventListener('pointermove', this.onDragMove);
        window.removeEventListener('pointerup', this.onDragEnd);
        window.removeEventListener('pointercancel', this.onDragEnd);
        this.cancelScroll();
    }

    protected override willUpdate(changed: ReadonlyMap<string, unknown>): void {
        if (changed.has('resetKey')) {
            const keyChanged = this.prevResetKey !== '' && this.prevResetKey !== this.resetKey;
            if (keyChanged) {
                this.pendingStart = this._startIndex;
                this.needsPosition = true;
                this.playing = false;
            }
            this.prevResetKey = this.resetKey;
        }
        if (changed.has('startIndex')) {
            this.pendingStart = this._startIndex;
            this.needsPosition = true;
        }
    }

    protected override updated(_changed: ReadonlyMap<string, unknown>): void {
        if (this.needsPosition) this.applyScrollState();
    }

    public onViewportRef(viewport: HTMLElement | null): void {
        if (viewport === this.viewport) return;
        this.viewport = viewport;
        if (viewport) this.needsPosition = true;
    }

    /**
     * Place a new viewport at the pending start slide, or at the slide that was
     * active before a rebuild. Runs after render, once the element has layout.
     * A plain item enrichment keeps the current slide instead of jumping back
     * to startIndex.
     */
    private applyScrollState(): void {
        const viewport = this.viewport;
        if (!viewport || viewport.clientHeight === 0 || this._items.length === 0) return;
        this.needsPosition = false;
        const target = this.pendingStart ?? this._activeIndex;
        this.pendingStart = null;
        const index = Math.max(0, Math.min(target, this._items.length - 1));
        viewport.scrollTop = index * viewport.clientHeight;
        this._activeIndex = index;
        this.navIndex = index;
        this.updateActive();
    }

    goToIndex(index: number): void {
        const viewport = this.viewport;
        if (!viewport) return;
        const target = Math.max(0, Math.min(index, this._items.length - 1));
        const to = target * viewport.clientHeight;
        this.navIndex = target;
        this.cancelScroll();
        viewport.classList.remove('no-snap');
        if (viewport.scrollTop === to && this._activeIndex === target) return;
        viewport.scrollTop = to;
        this.onScroll();
    }

    private makeFinish(viewport: HTMLElement, to: number): () => void {
        let done = false;
        return () => {
            if (done) return;
            done = true;
            if (this.scrollRaf !== null) {
                cancelAnimationFrame(this.scrollRaf);
                this.scrollRaf = null;
            }
            if (this.scrollTimer !== null) {
                clearTimeout(this.scrollTimer);
                this.scrollTimer = null;
            }
            if (!this.isConnected) return;
            viewport.scrollTop = to;
            this.onScroll();
            viewport.classList.remove('no-snap');
        };
    }

    private animateScroll(viewport: HTMLElement, from: number, to: number, finish: () => void): void {
        viewport.classList.add('no-snap');
        const start = performance.now();
        const duration = 420;
        const ease = (t: number): number => 1 - Math.pow(1 - t, EASE_EXPONENT);
        const step = (now: number): void => {
            const t = Math.min(1, (now - start) / duration);
            viewport.scrollTop = from + (to - from) * ease(t);
            this.onScroll();
            if (t < 1) this.scrollRaf = requestAnimationFrame(step);
            else finish();
        };
        this.scrollRaf = requestAnimationFrame(step);
        this.scrollTimer = setTimeout(finish, duration + SCROLL_SETTLE_MS);
    }

    private scrollToSlide(index: number): void {
        const viewport = this.viewport;
        if (!viewport) return;
        const target = Math.max(0, Math.min(index, this._items.length - 1));
        const from = viewport.scrollTop;
        const to = target * viewport.clientHeight;
        this.navIndex = target;
        if (from === to) {
            this.onScroll();
            return;
        }
        this.cancelScroll();
        const finish = this.makeFinish(viewport, to);
        const distant = Math.abs(target - this._activeIndex) > 1;
        if (distant || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            finish();
            return;
        }
        this.animateScroll(viewport, from, to, finish);
    }

    private cancelScroll(): void {
        if (this.scrollRaf !== null) {
            cancelAnimationFrame(this.scrollRaf);
            this.scrollRaf = null;
        }
        if (this.scrollTimer !== null) {
            clearTimeout(this.scrollTimer);
            this.scrollTimer = null;
        }
    }

    public nextSlide(): void {
        if (this.navIndex < this._items.length - 1) this.scrollToSlide(this.navIndex + 1);
        else this.onNearEnd();
    }

    public prevSlide(): void {
        if (this.navIndex > 0) this.scrollToSlide(this.navIndex - 1);
    }

    private onWheel = (event: WheelEvent): void => {
        event.preventDefault();
        this.wheelDelta += event.deltaY;
        const now = performance.now();
        if (now - this.lastWheelMove < WHEEL_COOLDOWN_MS) return;
        if (Math.abs(this.wheelDelta) < WHEEL_THRESHOLD_PX) return;
        if (this.wheelDelta > 0) this.nextSlide();
        else this.prevSlide();
        this.wheelDelta = 0;
        this.lastWheelMove = now;
    };

    private isEditableTarget(target: HTMLElement | null): boolean {
        return (
            !!target &&
            (target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.tagName === 'BUTTON' ||
                target.tagName === 'A' ||
                target.isContentEditable)
        );
    }

    private handleKey(key: string): boolean {
        if (key === 'ArrowDown' || key === 'PageDown') {
            this.nextSlide();
            return true;
        }
        if (key === ' ') {
            if (this.activeCanPlayPause()) this.toggleActivePlay();
            else this.nextSlide();
            return true;
        }
        if (key === 'ArrowUp' || key === 'PageUp') {
            this.prevSlide();
            return true;
        }
        return false;
    }

    private onWindowKeydown = (event: KeyboardEvent): void => {
        if (!this.isConnected) return;
        if (this.isEditableTarget(event.target as HTMLElement | null)) return;
        if (this.handleKey(event.key)) event.preventDefault();
    };

    public onScroll(): void {
        const viewport = this.viewport;
        if (!viewport || viewport.clientHeight === 0) return;
        const index = Math.round(viewport.scrollTop / viewport.clientHeight);
        if (index !== this._activeIndex) {
            this._activeIndex = index;
            if (this.scrollRaf === null && this.scrollTimer === null) this.navIndex = index;
            if (!this.activeCanPlayPause()) this._playing = false;
            this.updateActive();
            this.updateChrome();
            this.dispatchEvent(
                new CustomEvent('active-index-change', { detail: { index }, bubbles: true, composed: true }),
            );
        }
        if (index >= this._items.length - PREFETCH_LOOKAHEAD) this.onNearEnd();
    }

    private onNearEnd(): void {
        this.dispatchEvent(new CustomEvent('near-end', { bubbles: true, composed: true }));
    }

    /** Rebuild only the chrome, leaving slides intact. */
    private updateChrome(): void {
        const chrome = this.chromeEl;
        if (!chrome) return;
        const fresh = renderChrome(this);
        chrome.replaceChildren(...Array.from(fresh.children));
    }

    /** Move the mounted window and active styling without rebuilding the feed. */
    private updateActive(): void {
        this.syncWindow();
        const inners = this.root.querySelectorAll('.slide-inner');
        inners.forEach((inner, index) => {
            const active = index === this._activeIndex;
            inner.classList.toggle('active', active);
            const slide = inner.querySelector('vsc-scroll-slide') as ScrollSlide | null;
            if (slide) slide.active = active;
        });
    }

    private syncWindow(): void {
        const count = this._items.length;
        const from = Math.max(0, this._activeIndex - SLIDE_WINDOW);
        const to = Math.min(count - 1, this._activeIndex + SLIDE_WINDOW);
        const inners = this.root.querySelectorAll('.slide-inner');
        inners.forEach((inner, index) => {
            const mounted = inner.querySelector('vsc-scroll-slide');
            const inWindow = index >= from && index <= to;
            if (inWindow && !mounted) {
                inner.replaceChildren(this.createSlide(this._items[index]!, index));
            } else if (!inWindow && mounted) {
                const placeholder = document.createElement('div');
                placeholder.className = 'slide-placeholder';
                inner.replaceChildren(placeholder);
            }
        });
    }

    private createSlide(item: ScrollItem, index: number): ScrollSlide {
        const slide = document.createElement('vsc-scroll-slide') as ScrollSlide;
        slide.item = item;
        slide.active = index === this._activeIndex;
        slide.autoAdvance = this._autoAdvance;
        return slide;
    }

    /** Update item props, label, and chrome when the feed data changes in place. */
    private syncSlides(): void {
        const viewport = this.viewport;
        if (viewport) viewport.setAttribute('aria-label', this._label);
        const inners = this.root.querySelectorAll('.slide-inner');
        inners.forEach((inner, index) => {
            const item = this._items[index];
            const slide = inner.querySelector('vsc-scroll-slide') as ScrollSlide | null;
            if (slide && item) {
                slide.item = item;
                slide.autoAdvance = this._autoAdvance;
            }
        });
        this.updateChrome();
    }

    private onDragMove = (move: PointerEvent): void => {
        this.dragDelta = move.clientY - this.dragStartY;
    };
    private onDragEnd = (): void => {
        window.removeEventListener('pointermove', this.onDragMove);
        window.removeEventListener('pointerup', this.onDragEnd);
        window.removeEventListener('pointercancel', this.onDragEnd);
        this._dragging = false;
        this.viewport?.classList.remove('dragging');
        if (this.dragDelta < -DRAG_THRESHOLD_PX) this.nextSlide();
        else if (this.dragDelta > DRAG_THRESHOLD_PX) this.prevSlide();
        this.dragDelta = 0;
    };

    public onPointerDown(event: PointerEvent): void {
        if (event.pointerType !== 'mouse') return;
        event.preventDefault();
        this.dragStartY = event.clientY;
        this.dragDelta = 0;
        this._dragging = true;
        this.viewport?.classList.add('dragging');
        window.addEventListener('pointermove', this.onDragMove);
        window.addEventListener('pointerup', this.onDragEnd);
        window.addEventListener('pointercancel', this.onDragEnd);
    }

    public onRetry(): void {
        this.dispatchEvent(new CustomEvent('retry', { bubbles: true, composed: true }));
    }

    public onPlaybackChange(event: CustomEvent<{ playing: boolean }>): void {
        const active = this.root.querySelector('.slide-inner.active');
        if (active && event.composedPath().includes(active)) {
            this._playing = event.detail.playing;
            this.updateChrome();
        }
    }

    public onPlaybackEnded(event: Event): void {
        if (!this._autoAdvance || !this.isConnected) return;
        const active = this.root.querySelector('.slide-inner.active');
        if (active && event.composedPath().includes(active)) this.nextSlide();
    }

    public activeCanPlayPause(): boolean {
        const item = this._items[this._activeIndex];
        if (!item || classifyScrollItem(item) !== 'video') return false;
        const provider = embedProviderForUrl(item.videoUrl ?? item.url ?? null);
        return provider ? !!provider.commandPlayer : true;
    }

    public toggleActivePlay(event?: Event): void {
        if (event?.currentTarget instanceof HTMLElement) event.currentTarget.blur();
        const slide = this.root.querySelector('.slide-inner.active vsc-scroll-slide') as any;
        slide?.togglePlay();
    }

    private currentMode(): 'loading' | 'error' | 'empty' | 'slides' {
        if (this._loading && !this._items.length) return 'loading';
        if (this._error) return 'error';
        if (!this._loading && this._items.length === 0) return 'empty';
        return 'slides';
    }

    protected override render(): void {
        const mode = this.currentMode();
        if (mode !== 'slides') {
            if (mode === this.renderedMode) return;
            this.renderedMode = mode;
            this.renderedCount = -1;
            const state = renderState(this);
            if (state) this.setContent(state);
            return;
        }
        if (this.renderedMode !== 'slides' || this.renderedCount !== this._items.length) {
            this.renderedMode = 'slides';
            this.renderedCount = this._items.length;
            this.setContent(renderSlides(this));
            return;
        }
        this.syncSlides();
    }
}

customElements.define('vsc-scroll-viewport', ScrollViewport);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-scroll-viewport': ScrollViewport;
    }
}
