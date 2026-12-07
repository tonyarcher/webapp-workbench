import type { ArticleVideo } from '../../services/content/video';
import styles from './video-header.css?inline';

const MIN_POSTER_WIDTH_PX = 200;

/** Poster index that last loaded for a video, so repainted/remounted cards
 * start at the working poster instead of re-probing candidates into 404s. */
const resolvedPosterIndex = new Map<string, number>();
/** Poster indexes that failed (error or placeholder-sized) this session.
 * A cached index that later fails is skipped, never pinned: stepPoster
 * marks the failure and moves on, so a transient error cannot trap the
 * card repainting the same broken URL. */
const failedPosters = new Set<string>();

function posterKey(video: ArticleVideo): string {
    return `${video.provider}:${video.id ?? video.embedUrl}`;
}

function failedPosterKey(video: ArticleVideo, index: number): string {
    return `${posterKey(video)}:${index}`;
}

/** First usable poster at or after `preferred`, wrapping to earlier ones.
 * Returns posters.length when every candidate has failed. */
function firstUsablePosterIndex(video: ArticleVideo, preferred: number): number {
    const count = video.posters.length;
    if (count === 0) return 0;
    const start = Math.max(0, Math.min(preferred, count - 1));
    for (let index = start; index < count; index += 1) {
        if (!failedPosters.has(failedPosterKey(video, index))) return index;
    }
    for (let index = 0; index < start; index += 1) {
        if (!failedPosters.has(failedPosterKey(video, index))) return index;
    }
    return count;
}

export type VideoHeaderMode = 'preview' | 'embed';

export class VideoHeader extends HTMLElement {
    private _video: ArticleVideo | null = null;
    private _videoTitle = '';
    private _videoLink: string | undefined = undefined;
    private _mode: VideoHeaderMode = 'preview';

    get video() {
        return this._video as ArticleVideo;
    }
    set video(v: ArticleVideo) {
        this._video = v;
        this.posterIndex = firstUsablePosterIndex(v, resolvedPosterIndex.get(posterKey(v)) ?? 0);
        this.paint();
    }
    get videoTitle() {
        return this._videoTitle;
    }
    set videoTitle(v: string) {
        this._videoTitle = v;
        this.paint();
    }
    get videoLink() {
        return this._videoLink;
    }
    set videoLink(v: string | undefined) {
        this._videoLink = v;
        this.paint();
    }
    get mode() {
        return this._mode;
    }
    set mode(v: VideoHeaderMode) {
        this._mode = v;
        this.paint();
    }
    private posterIndex = 0;
    private root: HTMLDivElement | null = null;
    /** The preview img currently painted; load/error handlers for any other
     * img are stale (a video swap replaced it) and must not mutate caches. */
    private posterImg: HTMLImageElement | null = null;

    static get observedAttributes() {
        return ['mode', 'video-title', 'video-link'];
    }

    connectedCallback() {
        if (this.root) {
            this.paint();
            return;
        }
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'video-header';
        shadow.appendChild(this.root);
        this.paint();
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null) {
        if (name === 'mode') this.mode = (value as VideoHeaderMode) ?? 'preview';
        if (name === 'video-title') this.videoTitle = value ?? '';
        if (name === 'video-link') this.videoLink = value ?? undefined;
        this.paint();
    }

    // property setters for .video, .videoTitle, .videoLink, .mode
    private stepPoster() {
        if (!this.video) return;
        const video = this.video;
        if (this.posterIndex >= video.posters.length) return;
        // Mark this candidate failed before moving: at the last index the
        // old code repainted the same URL, so a cached-but-now-broken poster
        // looped error -> repaint -> error forever. Moving on (wrapping to
        // earlier untried candidates) always terminates: each step shrinks
        // the usable pool.
        failedPosters.add(failedPosterKey(video, this.posterIndex));
        if (resolvedPosterIndex.get(posterKey(video)) === this.posterIndex) {
            resolvedPosterIndex.delete(posterKey(video));
        }
        this.posterIndex = firstUsablePosterIndex(video, this.posterIndex + 1);
        this.paint();
    }

    private onPosterError() {
        this.stepPoster();
    }

    private onPosterLoad(img: HTMLImageElement) {
        if (!img || img.naturalWidth <= 0) return;
        if (img.naturalWidth < MIN_POSTER_WIDTH_PX) {
            this.stepPoster();
            return;
        }
        if (this.video) resolvedPosterIndex.set(posterKey(this.video), this.posterIndex);
    }

    private paint() {
        if (!this.root || !this.video) return;
        this.root.replaceChildren();
        this.posterImg = null;
        if (this.mode === 'embed') {
            this.renderPlayer();
        } else {
            this.renderPreview();
        }
    }

    private renderPreview() {
        if (!this.root || !this.video) return;
        // No watch-page link: a poster click bubbles to the row and opens the
        // article view. This reverses the regression from the vanilla refactor.
        const img = document.createElement('img');
        img.className = 'poster poster-link';
        img.tabIndex = 0;
        img.setAttribute('role', 'button');
        img.setAttribute('aria-label', `Open ${this.videoTitle}`);
        const posterUrl = this.video.posters[this.posterIndex];
        img.loading = 'lazy';
        img.decoding = 'async';
        if (posterUrl) img.src = posterUrl;
        img.alt = this.videoTitle;
        this.posterImg = img;
        const videoAtPaint = this.video;
        const indexAtPaint = this.posterIndex;
        const isCurrentPoster = (): boolean =>
            this.posterImg === img && this._video === videoAtPaint && this.posterIndex === indexAtPaint;
        img.addEventListener('load', (e) => {
            // A load resolving after a video swap belongs to the old paint;
            // acting on it would fail/pin the new video's current poster.
            if (!isCurrentPoster()) return;
            this.onPosterLoad(e.target as HTMLImageElement);
        });
        img.addEventListener('error', () => {
            if (!isCurrentPoster()) return;
            this.onPosterError();
        });
        img.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            img.click();
        });
        this.root.appendChild(img);
    }

    private renderPlayer() {
        if (!this.root || !this.video) return;
        // The host height can come from aspect-ratio, so a percentage-height
        // iframe needs a definite, positioned parent to fill it.
        const wrap = document.createElement('div');
        wrap.className = 'poster-wrap';
        const iframe = document.createElement('iframe');
        iframe.className = 'player';
        iframe.src = this.video.embedUrl;
        iframe.title = this.videoTitle;
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
        iframe.allowFullscreen = true;
        wrap.appendChild(iframe);
        this.root.appendChild(wrap);
    }
}

customElements.define('video-header', VideoHeader);
