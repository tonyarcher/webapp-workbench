import { safeHttpUrl } from '../../services/parser';
import { imageCandidates } from '../../services/image';
import { fetchArticleImage } from '../../services/api';
import styles from './lazy-img.css?inline';

const UPGRADE_WIDTH_RATIO = 0.7;

type LoadState = 'waiting' | 'loading' | 'loaded' | 'error';

const loadedSrcs = new Set<string>();
const imageLookedUp = new Set<string>();

export class LazyImg extends HTMLElement {
    private _src = '';
    private candidates: string[] = [];
    private candidateIndex = 0;
    private lowRes = false;
    private state: LoadState = 'waiting';
    private img: HTMLImageElement | null = null;
    private observer: IntersectionObserver | null = null;
    private readonly root: ShadowRoot;

    static get observedAttributes() {
        return ['src'];
    }

    constructor() {
        super();
        this.root = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        this.root.appendChild(style);
    }

    get src(): string {
        return this._src;
    }

    set src(value: string) {
        const next = value ?? '';
        if (this._src === next) return;
        this._src = next;
        // Try sharper siblings first. The URL the feed served is always last,
        // so a guessed URL that 404s or serves a placeholder cannot strand the card.
        this.candidates = imageCandidates(next);
        this.candidateIndex = 0;
        this.lowRes = false;
        this.reset();
    }

    connectedCallback() {
        const attr = this.getAttribute('src');
        if (attr != null && !this._src) this.src = attr;
        if (this.state === 'loaded' && !this.img && this.resolvedSrc()) {
            this.restoreLoaded();
            return;
        }
        if (this.state === 'loading') {
            // A prior load was interrupted by disconnect (virtual scroll);
            // restart, giving the fallback another chance if one is pending.
            this.state = 'waiting';
            this.img = null;
            this.lowRes = false;
        }
        this.render();
        this.ensureObserved();
        this.enrichFromSourcePage();
    }

    /** A card showing only a feed icon asks the API for the publisher's image. */
    private enrichFromSourcePage(): void {
        const id = this.getAttribute('data-article-id');
        if (!id || this.getAttribute('data-image-fallback') !== '1' || imageLookedUp.has(id)) return;
        imageLookedUp.add(id);
        void fetchArticleImage(id)
            .then((url) => {
                if (!url || !this.isConnected) {
                    // Allow a retry after a reconnect or an empty result.
                    imageLookedUp.delete(id);
                    return;
                }
                if (this.getAttribute('data-image-fallback') !== '1') return;
                this.removeAttribute('data-image-fallback');
                this.src = url;
            })
            .catch(() => {
                imageLookedUp.delete(id);
                // The soft frame around the fallback stays in place until a retry.
            });
    }

    disconnectedCallback() {
        this.observer?.disconnect();
        this.observer = null;
        if (this.state !== 'loaded' && this.img) {
            this.img.src = '';
        }
        this.img = null;
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null) {
        if (name === 'src') this.src = value ?? '';
    }

    private reset() {
        this.observer?.disconnect();
        this.observer = null;
        if (this.img) {
            this.img.src = '';
            this.img = null;
        }
        this.state = 'waiting';
        if (this.isConnected) {
            this.render();
            this.ensureObserved();
        }
    }

    private resolvedSrc(): string | undefined {
        const raw = (this.candidates[this.candidateIndex] ?? '').trim();
        return safeHttpUrl(raw) ?? (raw.startsWith('data:image/') ? raw : undefined);
    }

    /** True when the best available image would be visibly enlarged in this card. */
    private isLowRes(img: HTMLImageElement): boolean {
        const displayed = this.clientWidth || this.getBoundingClientRect().width;
        if (!displayed || !img.naturalWidth) return false;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        return img.naturalWidth < displayed * ratio * UPGRADE_WIDTH_RATIO;
    }

    /** Move to the next candidate when one fails or turns out to be a placeholder. */
    private nextCandidate(current: HTMLImageElement): boolean {
        if (this.candidateIndex + 1 >= this.candidates.length) return false;
        this.candidateIndex += 1;
        current.onload = null;
        current.onerror = null;
        current.src = '';
        this.img = null;
        this.state = 'waiting';
        this.load();
        return true;
    }

    private onLoaded(img: HTMLImageElement): void {
        if (this.isLowRes(img) && this.nextCandidate(img)) return;
        this.lowRes = this.isLowRes(img);
        loadedSrcs.add(img.src);
        this.state = 'loaded';
        this.img = img;
        this.render();
    }

    private restoreLoaded() {
        const src = this.resolvedSrc();
        if (!src) {
            this.state = 'error';
            this.img = null;
            this.render();
            return;
        }
        const img = document.createElement('img');
        img.alt = this.getAttribute('alt') ?? '';
        img.decoding = 'async';
        img.style.animation = 'none';
        img.src = src;
        this.img = img;
        this.state = 'loaded';
        loadedSrcs.add(src);
        if (this.isLowRes(img) && this.nextCandidate(img)) return;
        this.lowRes = this.isLowRes(img);
        this.render();
    }

    private ensureObserved() {
        if (!this.isConnected || this.state !== 'waiting' || !this._src) return;
        // Start loading promptly so above-the-fold media appears quickly, while
        // the placeholder/fade-in states keep the transition soft.
        this.load();
    }

    private load() {
        if (!this._src || this.state !== 'waiting') return;
        const src = this.resolvedSrc();
        if (!src) {
            this.state = 'error';
            this.render();
            return;
        }

        if (loadedSrcs.has(src)) {
            this.restoreLoaded();
            return;
        }

        const img = document.createElement('img');
        img.alt = this.getAttribute('alt') ?? '';
        img.decoding = 'async';
        img.onload = () => this.onLoaded(img);
        img.onerror = () => {
            if (this.nextCandidate(img)) return;
            this.state = 'error';
            this.img = null;
            this.render();
        };
        img.src = src;
        this.img = img;

        if (img.complete) {
            this.onLoaded(img);
            return;
        }

        this.state = 'loading';
        this.render();
    }

    private render() {
        // Keep the adopted <style> as first child.
        while (this.root.childNodes.length > 1) {
            this.root.removeChild(this.root.lastChild!);
        }
        if (this.state === 'loaded' && this.img) {
            if (this.lowRes) {
                // Keep the same palette in a blurred frame around the crisp
                // thumbnail instead of showing a hard, stretched edge.
                const frame = document.createElement('div');
                frame.className = 'low-res-frame';
                const backdrop = document.createElement('img');
                backdrop.className = 'low-res-backdrop';
                backdrop.src = this.img.src;
                backdrop.alt = '';
                backdrop.setAttribute('aria-hidden', 'true');
                this.img.className = 'low-res-foreground';
                frame.append(backdrop, this.img);
                this.root.appendChild(frame);
                return;
            }
            this.img.className = '';
            this.root.appendChild(this.img);
            return;
        }
        const placeholder = document.createElement('div');
        placeholder.className = `lazy-placeholder${this.state === 'error' ? ' lazy-error' : ''}`;
        this.root.appendChild(placeholder);
    }
}

customElements.define('lazy-img', LazyImg);
