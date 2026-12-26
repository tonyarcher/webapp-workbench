import { safeHttpUrl } from '../../services/feeds/parser';
import { imageCandidates } from '../../services/content/image';
import { authEpoch } from '../../services/auth';
import styles from './lazy-img.css?inline';
import { articleImageApi } from '../../services/api';

const UPGRADE_WIDTH_RATIO = 0.7;
/** Start loading this far ahead of the viewport so scroll-ahead cards are
 * already decoded when they arrive: scrolling should reveal pre-loaded
 * content like a newspaper page, not pop placeholders in. The margin covers
 * the mount-all cap (60 card rows ≈ 30k px in article-list-virtualizer.ts),
 * so every mounted card's image loads at open instead of during scroll. */
const IMAGE_NEAR_VIEWPORT_MARGIN = '32000px';

type LoadState = 'waiting' | 'loading' | 'loaded' | 'error';

const loadedSrcs = new Set<string>();
/** Session memory for dead feed URLs: without it every repaint/scroll pass
 * re-requested the same 404s. Keyed by src; a reload retries once. */
const failedSrcs = new Set<string>();
/** Articles already asked about their publisher image (any outcome). The
 * enrich endpoint fetches the publisher page server-side, so an empty or
 * 404 result must not be retried on every remount. */
const imageLookedUp = new Set<string>();
/** Publisher images found for articles that scrolled away mid-flight. */
const enrichedImages = new Map<string, string>();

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
        this.candidates = imageCandidates(next);
        this.candidateIndex = 0;
        this.lowRes = false;
        this.reset();
    }

    connectedCallback() {
        const attr = this.getAttribute('src');
        if (attr != null && !this._src) this.src = attr;
        const resolved = this.resolvedSrc();
        if (this.state === 'loaded' && !this.img && resolved) {
            this.restoreLoaded();
            return;
        }
        // A row rebuilt by a list repaint (or a virtual-scroll remount) would
        // flash the placeholder until the IntersectionObserver fired and
        // restoreLoaded() ran. A src already loaded this session is safe to
        // paint now, which keeps images stable during library/count refreshes.
        if (this.state === 'waiting' && resolved && loadedSrcs.has(resolved)) {
            this.restoreLoaded();
            return;
        }
        // A load in flight across a virtual-scroll disconnect keeps going:
        // blanking and restarting it on every remount re-requested the same
        // image and flashed the placeholder. onLoaded renders when it lands.
        if (this.state === 'loading' && this.img) {
            this.ensureObserved();
            return;
        }
        // An enriched publisher image remembered this session applies now,
        // not after the observer round-trip: remounts during scroll would
        // otherwise flash the gradient placeholder over a known image.
        if (this.getAttribute('data-image-fallback') === '1' && this.applyEnrichedImage()) return;
        this.render();
        this.ensureObserved();
    }

    private enrichKey(id: string): string {
        return `${authEpoch()}:${id}`;
    }

    /** Apply a previously discovered publisher image, if one is remembered. */
    private applyEnrichedImage(): boolean {
        const id = this.getAttribute('data-article-id');
        if (!id) return false;
        const url = enrichedImages.get(this.enrichKey(id));
        if (!url) return false;
        this.removeAttribute('data-image-fallback');
        this.src = url;
        return true;
    }

    /**
     * A card showing only a feed icon asks the API for the publisher's image.
     * Runs only once the card is near the viewport (see activate). Outcomes
     * are remembered for the session: the endpoint fetches the publisher
     * page server-side, so retrying an empty/404 result on every remount
     * cost a server page fetch per repaint.
     */
    private enrichFromSourcePage(): void {
        const id = this.getAttribute('data-article-id');
        if (!id || this.getAttribute('data-image-fallback') !== '1') return;
        if (this.applyEnrichedImage()) return;
        const key = this.enrichKey(id);
        if (imageLookedUp.has(key)) return;
        imageLookedUp.add(key);
        void articleImageApi
            .article(id)
            .then((url) => {
                if (!url) return;
                enrichedImages.set(key, url);
                if (!this.isConnected || this.getAttribute('data-image-fallback') !== '1') return;
                this.removeAttribute('data-image-fallback');
                this.src = url;
            })
            .catch(() => {
                // Negative-cached by imageLookedUp for the session; the soft
                // frame around the fallback stays in place.
            });
    }

    disconnectedCallback() {
        this.observer?.disconnect();
        this.observer = null;
        // Keep the img (and any in-flight load): virtual scroll disconnects
        // and reconnects rows constantly, and blanking src here cancelled
        // loads that then restarted on reconnect — repeated requests and a
        // placeholder flash per pass. The element is garbage with the host
        // when the row is truly gone.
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
            const resolved = this.resolvedSrc();
            if (resolved && loadedSrcs.has(resolved)) {
                this.restoreLoaded();
                return;
            }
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
        if (!this.isConnected || this.state !== 'waiting' || this.observer) return;
        const isFallback = this.getAttribute('data-image-fallback') === '1';
        if (!this._src && !isFallback) return;
        if (typeof IntersectionObserver === 'undefined') {
            this.activate();
            return;
        }
        this.observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) this.activate();
            },
            { rootMargin: IMAGE_NEAR_VIEWPORT_MARGIN },
        );
        this.observer.observe(this);
    }

    /** The card is near the viewport: load its image, or enrich a fallback icon. */
    private activate(): void {
        this.observer?.disconnect();
        this.observer = null;
        if (this.getAttribute('data-image-fallback') === '1') {
            // Do not load the feed icon itself: it is a 32px favicon that
            // often 404s. Wait for the publisher image instead.
            this.enrichFromSourcePage();
            return;
        }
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

        if (this.getAttribute('data-image-fallback') === '1') return;
        if (failedSrcs.has(src)) {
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
            failedSrcs.add(img.src);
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
