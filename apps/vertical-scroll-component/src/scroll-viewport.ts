import { VscElement } from './element';
import type { ScrollItem } from './types';
import { classifyScrollItem } from './media';
import { embedProviderForUrl } from './embeds';

import styles from './scroll-viewport.css?inline';

const WHEEL_THRESHOLD_PX = 40;
const WHEEL_COOLDOWN_MS = 900;
const PREFETCH_LOOKAHEAD = 3;
const DRAG_THRESHOLD_PX = 40;
const VIEWPORT_PLAY_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 5.5v13l11-6.5Z" fill="currentColor"/></svg>`;
const VIEWPORT_PAUSE_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 5h3.5v14H7ZM13.5 5H17v14h-3.5Z" fill="currentColor"/></svg>`;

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
    private startApplied = false;
    private navIndex = 0;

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
                this.startApplied = false;
                this.playing = false;
            }
            this.prevResetKey = this.resetKey;
        }
        if (changed.has('startIndex')) this.startApplied = false;
    }

    protected override updated(_changed: ReadonlyMap<string, unknown>): void {
        this.applyStartIndex();
    }

    private onViewportRef(viewport: HTMLElement | null): void {
        if (viewport === this.viewport) return;
        this.viewport = viewport;
        this.startApplied = false;
        if (viewport) this.applyStartIndex();
    }

    private applyStartIndex(): void {
        const viewport = this.viewport;
        if (this.startApplied || !viewport || viewport.clientHeight === 0 || this._items.length === 0) return;
        const target = Math.max(0, Math.min(this._startIndex, this._items.length - 1));
        viewport.scrollTop = target * viewport.clientHeight;
        this._activeIndex = target;
        this.navIndex = target;
        this.startApplied = true;
        this.onScroll();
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
        const ease = (t: number): number => 1 - Math.pow(1 - t, 3);
        const step = (now: number): void => {
            const t = Math.min(1, (now - start) / duration);
            viewport.scrollTop = from + (to - from) * ease(t);
            this.onScroll();
            if (t < 1) this.scrollRaf = requestAnimationFrame(step);
            else finish();
        };
        this.scrollRaf = requestAnimationFrame(step);
        this.scrollTimer = setTimeout(finish, duration + 150);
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

    private nextSlide(): void {
        if (this.navIndex < this._items.length - 1) this.scrollToSlide(this.navIndex + 1);
        else this.onNearEnd();
    }

    private prevSlide(): void {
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

    private onScroll(): void {
        const viewport = this.viewport;
        if (!viewport || viewport.clientHeight === 0) return;
        const index = Math.round(viewport.scrollTop / viewport.clientHeight);
        if (index !== this._activeIndex) {
            this._activeIndex = index;
            if (this.scrollRaf === null && this.scrollTimer === null) this.navIndex = index;
            if (!this.activeCanPlayPause()) this._playing = false;
            this.dispatchEvent(
                new CustomEvent('active-index-change', { detail: { index }, bubbles: true, composed: true }),
            );
        }
        if (index >= this._items.length - PREFETCH_LOOKAHEAD) this.onNearEnd();
        this.updateActive();
    }

    private onNearEnd(): void {
        this.dispatchEvent(new CustomEvent('near-end', { bubbles: true, composed: true }));
    }

    /** Rebuild only the chrome, leaving slides intact. */
    private updateChrome(): void {
        const chrome = this.chromeEl;
        if (!chrome) return;
        const fresh = this.renderChrome();
        chrome.replaceChildren(...Array.from(fresh.children));
    }

    /** Update active styling and slide props without rebuilding slides. */
    private updateActive(): void {
        const inners = this.root.querySelectorAll('.slide-inner');
        inners.forEach((inner, index) => {
            const active = index === this._activeIndex;
            inner.classList.toggle('active', active);
            const slide = inner.querySelector('vsc-scroll-slide') as any;
            if (slide) slide.active = active;
        });
        // no full re-render; chrome is updated imperatively when needed
    }

    private onDragMove = (move: PointerEvent): void => {
        this.dragDelta = move.clientY - this.dragStartY;
    };
    private onDragEnd = (): void => {
        window.removeEventListener('pointermove', this.onDragMove);
        window.removeEventListener('pointerup', this.onDragEnd);
        window.removeEventListener('pointercancel', this.onDragEnd);
        this._dragging = false;
        this.invalidate('dragging', true);
        if (this.dragDelta < -DRAG_THRESHOLD_PX) this.nextSlide();
        else if (this.dragDelta > DRAG_THRESHOLD_PX) this.prevSlide();
        this.dragDelta = 0;
    };

    private onPointerDown(event: PointerEvent): void {
        if (event.pointerType !== 'mouse') return;
        event.preventDefault();
        this.dragStartY = event.clientY;
        this.dragDelta = 0;
        this._dragging = true;
        this.invalidate('dragging', false);
        window.addEventListener('pointermove', this.onDragMove);
        window.addEventListener('pointerup', this.onDragEnd);
        window.addEventListener('pointercancel', this.onDragEnd);
    }

    private onRetry(): void {
        this.dispatchEvent(new CustomEvent('retry', { bubbles: true, composed: true }));
    }

    private onPlaybackChange(event: CustomEvent<{ playing: boolean }>): void {
        const active = this.root.querySelector('.slide-inner.active');
        if (active && event.composedPath().includes(active)) {
            this._playing = event.detail.playing;
            this.updateChrome();
        }
    }

    private onPlaybackEnded(event: Event): void {
        if (!this._autoAdvance || !this.isConnected) return;
        const active = this.root.querySelector('.slide-inner.active');
        if (active && event.composedPath().includes(active)) this.nextSlide();
    }

    private activeCanPlayPause(): boolean {
        const item = this._items[this._activeIndex];
        if (!item || classifyScrollItem(item) !== 'video') return false;
        const provider = embedProviderForUrl(item.videoUrl ?? item.url ?? null);
        return provider ? !!provider.commandPlayer : true;
    }

    private toggleActivePlay(event?: Event): void {
        if (event?.currentTarget instanceof HTMLElement) event.currentTarget.blur();
        const slide = this.root.querySelector('.slide-inner.active vsc-scroll-slide') as any;
        slide?.togglePlay();
    }

    private renderState(): Node | null {
        if (this._loading && !this._items.length) {
            const wrap = document.createElement('div');
            wrap.className = 'scroll-state';
            const skel = document.createElement('div');
            skel.className = 'skeleton-slide';
            wrap.appendChild(skel);
            return wrap;
        }
        if (this._error) {
            const wrap = document.createElement('div');
            wrap.className = 'scroll-state';
            const t = document.createElement('p');
            t.className = 'state-title';
            t.textContent = 'Could not load the feed';
            const d = document.createElement('p');
            d.className = 'state-detail';
            d.textContent = this._error;
            const actions = document.createElement('div');
            actions.className = 'state-actions';
            const btn = document.createElement('button');
            btn.className = 'retry-button';
            btn.textContent = 'Retry';
            btn.addEventListener('click', () => this.onRetry());
            actions.appendChild(btn);
            wrap.append(t, d, actions);
            return wrap;
        }
        if (!this._loading && this._items.length === 0) {
            const wrap = document.createElement('div');
            wrap.className = 'scroll-state';
            const t = document.createElement('p');
            t.className = 'state-title';
            t.textContent = 'Nothing here yet';
            wrap.appendChild(t);
            return wrap;
        }
        return null;
    }

    private renderSlideItem(item: ScrollItem, index: number, from: number, to: number, count: number): Node {
        const section = document.createElement('section');
        section.className = 'slide';
        section.style.transform = `translateY(${index * 100}%)`;
        section.style.height = `${100 / count}%`;

        const inner = document.createElement('div');
        inner.className = `slide-inner${index === this._activeIndex ? ' active' : ''}`;

        const visible = index >= from && index <= to;
        if (visible) {
            const slide = document.createElement('vsc-scroll-slide') as any;
            slide.item = item;
            slide.active = index === this._activeIndex;
            slide.autoAdvance = this._autoAdvance;
            inner.appendChild(slide);
        } else {
            const ph = document.createElement('div');
            ph.className = 'slide-placeholder';
            inner.appendChild(ph);
        }
        section.appendChild(inner);
        return section;
    }

    private renderChrome(): HTMLElement {
        const chrome = document.createElement('div');
        chrome.className = 'feed-chrome';

        const prev = document.createElement('button');
        prev.className = 'nav-arrow prev';
        prev.setAttribute('aria-label', 'Previous post');
        prev.textContent = '↑';
        prev.addEventListener('click', () => this.prevSlide());
        chrome.appendChild(prev);

        if (this.activeCanPlayPause()) {
            const play = document.createElement('button');
            play.className = 'nav-arrow play';
            play.setAttribute('aria-label', this._playing ? 'Pause video' : 'Play video');
            play.innerHTML = this._playing ? VIEWPORT_PAUSE_ICON : VIEWPORT_PLAY_ICON;
            play.addEventListener('click', (e) => this.toggleActivePlay(e));
            chrome.appendChild(play);
        }

        const next = document.createElement('button');
        next.className = 'nav-arrow next';
        next.setAttribute('aria-label', 'Next post');
        next.textContent = '↓';
        next.addEventListener('click', () => this.nextSlide());
        chrome.appendChild(next);

        return chrome;
    }

    private renderSlides(): Node {
        const count = this._items.length;
        const from = 0;
        const to = count - 1;

        const viewport = document.createElement('div');
        viewport.className = `scroll-viewport${this._dragging ? ' dragging' : ''}`;
        viewport.tabIndex = 0;
        viewport.setAttribute('role', 'group');
        if (this._label) viewport.setAttribute('aria-label', this._label);
        viewport.addEventListener('scroll', () => this.onScroll());
        viewport.addEventListener('pointerdown', (e) => this.onPointerDown(e as PointerEvent));
        viewport.addEventListener('playback-change', (e) =>
            this.onPlaybackChange(e as CustomEvent<{ playing: boolean }>),
        );
        viewport.addEventListener('playback-ended', (e) => this.onPlaybackEnded(e));
        this.onViewportRef(viewport);

        const slides = document.createElement('div');
        slides.className = 'slides';
        slides.style.height = `${count * 100}%`;
        for (let i = 0; i < count; i++) {
            slides.appendChild(this.renderSlideItem(this._items[i]!, i, from, to, count));
        }
        viewport.appendChild(slides);

        const wrap = document.createElement('div');
        const chrome = this.renderChrome();
        this.chromeEl = chrome;
        wrap.append(viewport, chrome);
        return wrap;
    }

    protected override render(): void {
        const state = this.renderState();
        this.setContent(state ?? this.renderSlides());
    }
}

customElements.define('vsc-scroll-viewport', ScrollViewport);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-scroll-viewport': ScrollViewport;
    }
}
