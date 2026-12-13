import { VscElement } from '../element';
import { safeUrl } from '../util/url';
import styles from './media-image.css?inline';

const PERCENT = 100;
const DRAG_START_THRESHOLD_PX = 6;

const DRAG_THRESHOLD_PX = 40;

export class ScrollMediaImage extends VscElement {
    static override styles = styles;

    private _images: string[] = [];
    private _sensitive = false;
    private revealed = false;
    private index = 0;
    private _dragged = false;

    private get dragged(): boolean {
        return this._dragged;
    }
    private set dragged(next: boolean) {
        if (this._dragged === next) return;
        const old = this._dragged;
        this._dragged = next;
        this.invalidate('dragged', old);
    }

    private dragStartX = 0;
    private dragDelta = 0;

    private stage: HTMLElement | null = null;
    private track: HTMLElement | null = null;
    private dots: HTMLElement | null = null;
    private renderedImages: string[] | null = null;
    private renderedSensitive: boolean | null = null;

    get images(): string[] {
        return this._images;
    }
    set images(next: string[]) {
        const old = this._images;
        this._images = next;
        this.invalidate('images', old);
    }

    /** Sensitive media renders blurred until tapped (reset when images change). */
    get sensitive(): boolean {
        return this._sensitive;
    }
    set sensitive(next: boolean) {
        const old = this._sensitive;
        this._sensitive = next;
        this.invalidate('sensitive', old);
    }

    private readonly onDragMove = (move: PointerEvent): void => {
        this.dragDelta = move.clientX - this.dragStartX;
        if (Math.abs(this.dragDelta) > DRAG_START_THRESHOLD_PX) this.dragged = true;
    };
    private readonly onDragEnd = (): void => {
        window.removeEventListener('pointermove', this.onDragMove);
        window.removeEventListener('pointerup', this.onDragEnd);
        window.removeEventListener('pointercancel', this.onDragEnd);
        if (this.dragDelta < -DRAG_THRESHOLD_PX) this.next();
        else if (this.dragDelta > DRAG_THRESHOLD_PX) this.prev();
        this.dragDelta = 0;
    };

    override disconnectedCallback(): void {
        window.removeEventListener('pointermove', this.onDragMove);
        window.removeEventListener('pointerup', this.onDragEnd);
        window.removeEventListener('pointercancel', this.onDragEnd);
    }

    private readonly onPointerDown = (event: PointerEvent): void => {
        if (event.pointerType === 'mouse') event.preventDefault();
        this.dragStartX = event.clientX;
        this.dragDelta = 0;
        this.dragged = false;
        window.addEventListener('pointermove', this.onDragMove);
        window.addEventListener('pointerup', this.onDragEnd);
        window.addEventListener('pointercancel', this.onDragEnd);
    };

    /** Reveals blurred sensitive media and drops the activation semantics. */
    private revealSensitive(): void {
        this.revealed = true;
        if (!this.stage) return;
        this.stage.classList.remove('sensitive-blur');
        this.stage.removeAttribute('aria-label');
        this.stage.removeAttribute('role');
        this.stage.removeAttribute('tabindex');
    }

    private readonly onRevealKeyDown = (event: KeyboardEvent): void => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        this.revealSensitive();
    };

    private readonly onClick = (event: Event): void => {
        if (this._sensitive && !this.revealed) {
            event.preventDefault();
            event.stopPropagation();
            this.revealSensitive();
            return;
        }
        if (this.dragged) {
            event.preventDefault();
            event.stopPropagation();
            this.dragged = false;
        }
    };

    private next(): void {
        if (this.index < this._images.length - 1) {
            this.index++;
            this.invalidate('index', this.index - 1);
        }
    }

    private prev(): void {
        if (this.index > 0) {
            this.index--;
            this.invalidate('index', this.index + 1);
        }
    }

    private stop(event: Event): void {
        event.preventDefault();
        event.stopPropagation();
    }

    protected override render(): void {
        const images = this._images;
        if (!this.sameImages(images, this.renderedImages) || this._sensitive !== this.renderedSensitive) {
            this.revealed = false;
            this.buildStage(images);
            this.renderedImages = images.slice();
            this.renderedSensitive = this._sensitive;
            const maxIndex = Math.max(0, images.length - 1);
            if (this.index > maxIndex) this.index = maxIndex;
        }
        this.updatePosition();
        this.updateDragging();
    }

    private sameImages(a: readonly string[], b: readonly string[] | null): boolean {
        if (!b || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    private buildStage(images: readonly string[]): void {
        const stage = document.createElement('div');
        stage.className = this._sensitive && !this.revealed ? 'media-stage sensitive-blur' : 'media-stage';
        if (this._sensitive && !this.revealed) {
            stage.setAttribute('aria-label', 'Sensitive media. Activate to reveal.');
            stage.setAttribute('role', 'button');
            stage.tabIndex = 0;
            stage.addEventListener('keydown', this.onRevealKeyDown);
        }
        stage.addEventListener('pointerdown', this.onPointerDown);
        stage.addEventListener('click', this.onClick);

        const track = document.createElement('div');
        track.className = 'carousel-track';
        for (const src of images) track.appendChild(this.carouselSlide(src));

        stage.appendChild(track);

        if (images.length >= 2) {
            stage.appendChild(this.arrow('prev', 'Previous image', '‹', () => this.prev()));
            stage.appendChild(this.arrow('next', 'Next image', '›', () => this.next()));
            const dots = document.createElement('div');
            dots.className = 'carousel-dots';
            for (let i = 0; i < images.length; i++) {
                const dot = document.createElement('span');
                dot.className = 'dot';
                dots.appendChild(dot);
            }
            stage.appendChild(dots);
            this.dots = dots;
        } else {
            this.dots = null;
        }

        this.stage = stage;
        this.track = track;
        this.setContent(stage);
    }

    private arrow(className: 'prev' | 'next', label: string, text: string, action: () => void): HTMLButtonElement {
        const button = document.createElement('button');
        button.className = `carousel-arrow ${className}`;
        button.setAttribute('aria-label', label);
        button.textContent = text;
        button.addEventListener('click', (event: Event) => {
            this.stop(event);
            action();
        });
        return button;
    }

    private carouselSlide(src: string): HTMLElement {
        const slide = document.createElement('div');
        slide.className = 'carousel-slide';
        const safe = safeUrl(src);
        if (safe) {
            const img = document.createElement('img');
            img.className = 'media-img';
            img.src = safe;
            img.alt = '';
            img.loading = 'lazy';
            img.draggable = false;
            img.referrerPolicy = 'no-referrer';
            slide.appendChild(img);
        }
        return slide;
    }

    private updatePosition(): void {
        if (this.track) this.track.style.transform = `translateX(${-this.index * PERCENT}%)`;
        if (this.dots) {
            const children = this.dots.children;
            for (let i = 0; i < children.length; i++) {
                children[i]?.classList.toggle('active', i === this.index);
            }
        }
    }

    private updateDragging(): void {
        if (this.stage) this.stage.classList.toggle('dragging', this.dragged);
    }
}

customElements.define('vsc-media-image', ScrollMediaImage);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-media-image': ScrollMediaImage;
    }
}
