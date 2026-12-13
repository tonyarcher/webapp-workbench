import { VscElement } from '../element';
import { classifyScrollItem } from '../media/media';
import { embedProviderForUrl } from '../embeds';
import { stripImageProxy } from '../embeds/util';
import { compactNumber, timeAgo } from '../util/format';
import { safeUrl } from '../util/url';
import type { ScrollItem } from '../types';
import { ScrollMediaVideo } from '../media/media-video';
import { ScrollMediaImage } from '../media/media-image';
import { ScrollMediaText } from '../media/media-text';
import styles from './scroll-slide.css?inline';

const UP_ICON = `<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M6 2 11 10H1Z" fill="currentColor"/></svg>`;
const DOWN_ICON = `<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M6 10 11 2H1Z" fill="currentColor"/></svg>`;
const COMMENT_ICON = `<svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><path d="M7 1C3.7 1 1 3.2 1 6c0 1.6.8 3 2.1 4-.2 1-.8 2.4-1.6 3.2-.2.2.1.6.4.5 1.5-.5 2.5-1.2 3.1-2C6 12 6.5 12 7 12c3.3 0 6-2.2 6-5S10.3 1 7 1Z" fill="currentColor"/></svg>`;
const EXPAND_ICON = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6.5 8 10.5 12 6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const COLLAPSE_ICON = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 9.5 8 5.5 12 9.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export class ScrollSlide extends VscElement {
    static override styles = styles;

    private _item!: ScrollItem;
    private _active = false;
    private _autoAdvance = false;
    private _expanded = false;
    private cwRevealed = false;
    private renderedItem: ScrollItem | null = null;

    get item(): ScrollItem {
        return this._item;
    }
    set item(next: ScrollItem) {
        if (this._item === next) return;
        const old = this._item;
        this._item = next;
        this._expanded = classifyScrollItem(next) !== 'video';
        this.cwRevealed = false;
        this.invalidate('item', old);
    }

    get active(): boolean {
        return this._active;
    }
    set active(next: boolean) {
        if (this._active === next) return;
        const old = this._active;
        this._active = next;
        this.invalidate('active', old);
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

    get expanded(): boolean {
        return this._expanded;
    }

    private toggleExpanded(): void {
        this._expanded = !this._expanded;
        this.invalidate('expanded', !this._expanded);
    }

    /** Mirrors renderMedia's fallthrough: text-rendered items gate themselves in media-text. */
    private rendersAsText(item: ScrollItem): boolean {
        const kind = classifyScrollItem(item);
        if (kind === 'link') return !item.thumbnailUrl;
        return kind === 'text';
    }

    /** Content-warning gate for media slides: media stays blurred until revealed. Text slides gate themselves in media-text. */
    private cwGated(): boolean {
        if (!this._item?.warning || this.cwRevealed) return false;
        return !this.rendersAsText(this._item);
    }

    private renderCwRow(): HTMLElement | null {
        const warning = this._item?.warning;
        if (!warning || this.rendersAsText(this._item!)) return null;
        const row = document.createElement('div');
        row.className = 'cw-row';
        const label = document.createElement('span');
        label.className = 'cw-label';
        label.textContent = warning;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'cw-toggle';
        toggle.textContent = this.cwRevealed ? 'Hide media' : 'Show media';
        toggle.setAttribute('aria-expanded', String(this.cwRevealed));
        toggle.addEventListener('click', (event) => {
            event.stopPropagation();
            this.toggleCw();
        });
        row.append(label, toggle);
        return row;
    }

    private toggleCw(): void {
        this.cwRevealed = !this.cwRevealed;
        const container = this.root.querySelector('.scroll-slide');
        container?.classList.toggle('cw-gated', this.cwGated());
        const mediaWrap = this.root.querySelector('.media-wrap') as HTMLDivElement | null;
        if (mediaWrap) mediaWrap.inert = this.cwGated();
        const toggle = this.root.querySelector('.cw-toggle') as HTMLButtonElement | null;
        if (toggle) {
            toggle.textContent = this.cwRevealed ? 'Hide media' : 'Show media';
            toggle.setAttribute('aria-expanded', String(this.cwRevealed));
        }
    }

    togglePlay(): void {
        const video = this.root.querySelector('vsc-media-video') as ScrollMediaVideo | null;
        video?.togglePlay();
    }

    protected override willUpdate(changed: ReadonlyMap<string, unknown>): void {
        if (changed.has('item')) {
            const item = this._item;
            if (item) this._expanded = classifyScrollItem(item) !== 'video';
        }
    }

    private handleFor(item: ScrollItem): string | null {
        return item.author ? `@${item.author}` : null;
    }

    private shorthandDate(date: string | null | undefined): string | null {
        if (!date) return null;
        return date.trim().split(/\s+/)[0] ?? date.trim();
    }

    private displayNameFor(item: ScrollItem): string | null {
        return item.authorName?.trim() || null;
    }

    private shouldShowName(displayName: string | null, handle: string | null, author: string | undefined): boolean {
        return !!displayName && displayName !== author && displayName !== handle;
    }

    private captionFor(item: ScrollItem, handle: string | null, displayName: string | null): string | null {
        if (!item.title) return null;
        if (item.title === handle || item.title === displayName || item.title === `TikTok ${item.id}`) return null;
        return item.title;
    }

    private profileUrl(item: ScrollItem): string | null {
        if (!item.author) return null;
        const providerName = embedProviderForUrl(item.videoUrl ?? item.url ?? null)?.name;
        const host =
            providerName === 'instagram'
                ? `https://www.instagram.com/${encodeURIComponent(item.author)}/`
                : `https://www.tiktok.com/@${encodeURIComponent(item.author)}`;
        return safeUrl(host);
    }

    private sourceIdFor(item: ScrollItem): string | null {
        const raw = item.videoUrl ?? item.url ?? null;
        if (!raw) return null;
        const provider = embedProviderForUrl(raw);
        if (provider?.name !== 'tiktok' && provider?.name !== 'instagram') return null;
        const clipId = provider.id(stripImageProxy(raw));
        if (!clipId) return null;
        return provider.name === 'instagram' ? `Instagram ${clipId}` : `TikTok ${clipId}`;
    }

    private isMetaEmpty(
        handle: string | null,
        showName: boolean,
        caption: string | null,
        sourceId: string | null,
        original: string | null,
    ): boolean {
        return !handle && !showName && !caption && !sourceId && !original;
    }

    private renderMedia(): Node {
        const item = this._item;
        const kind = classifyScrollItem(item);
        const existing = this.root.querySelector('.media-wrap > *');
        if (kind === 'video') {
            const element =
                existing instanceof ScrollMediaVideo
                    ? existing
                    : (document.createElement('vsc-media-video') as ScrollMediaVideo);
            element.item = item;
            element.active = this._active;
            element.autoAdvance = this._autoAdvance;
            return element;
        }
        if (kind === 'image') return this.imageElement(existing, item.imageUrls ?? []);
        if (kind === 'link' && item.thumbnailUrl) return this.imageElement(existing, [item.thumbnailUrl]);
        const element =
            existing instanceof ScrollMediaText
                ? existing
                : (document.createElement('vsc-media-text') as ScrollMediaText);
        element.item = item;
        return element;
    }

    private imageElement(existing: Element | null, images: string[]): ScrollMediaImage {
        const element =
            existing instanceof ScrollMediaImage
                ? existing
                : (document.createElement('vsc-media-image') as ScrollMediaImage);
        element.images = images;
        element.sensitive = this._item?.nsfw === true;
        return element;
    }

    private renderLinkChip(): Node | null {
        const item = this._item!;
        if (classifyScrollItem(item) !== 'link') return null;
        const link = safeUrl(item.linkUrl ?? null);
        if (!link) return null;
        const a = document.createElement('a');
        a.className = 'link-chip';
        a.href = link;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = 'Open link ↗';
        a.addEventListener('click', (e) => e.stopPropagation());
        return a;
    }

    private renderStats(): Node | null {
        const item = this._item!;
        if (!item.stats) return null;
        const span = document.createElement('span');
        span.className = 'stats-row';
        const up = document.createElement('span');
        up.className = 'stat up';
        up.innerHTML = `${UP_ICON} ${compactNumber(item.stats.up)}`;
        const down = document.createElement('span');
        down.className = 'stat down';
        down.innerHTML = `${DOWN_ICON} ${compactNumber(item.stats.down)}`;
        const comments = document.createElement('span');
        comments.className = 'stat';
        comments.innerHTML = `${COMMENT_ICON} ${compactNumber(item.stats.comments)}`;
        span.append(up, down, comments);
        return span;
    }

    private isLetterbox(): boolean {
        const item = this._item!;
        const providerName = embedProviderForUrl(item.videoUrl ?? item.url ?? null)?.name;
        return providerName === 'tiktok' || providerName === 'instagram';
    }

    private renderLetterboxAuthor(handle: string | null, authorUrl: string | null): Node {
        if (handle && authorUrl) {
            const a = document.createElement('a');
            a.className = 'meta-author';
            a.href = authorUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = handle;
            a.addEventListener('click', (e) => e.stopPropagation());
            return a;
        }
        if (handle) {
            const div = document.createElement('div');
            div.className = 'meta-author';
            div.textContent = handle;
            return div;
        }
        return document.createComment('');
    }

    private renderLetterboxMeta(): Node {
        const item = this._item!;
        const handle = this.handleFor(item);
        const displayName = this.displayNameFor(item);
        const showName = this.shouldShowName(displayName, handle, item.author);
        const caption = this.captionFor(item, handle, displayName);
        const sourceId = this.sourceIdFor(item);
        const original = safeUrl(item.originalUrl ?? null);
        const date = this.shorthandDate(item.date ?? null);
        if (this.isMetaEmpty(handle, showName, caption, sourceId, original) && !date) return document.createComment('');

        const container = document.createElement('div');
        container.className = 'slide-meta';
        container.addEventListener('pointerdown', (e) => e.stopPropagation());

        if (date) {
            const d = document.createElement('div');
            d.className = 'meta-date';
            d.textContent = date;
            container.appendChild(d);
        }
        if (showName && displayName) {
            const n = document.createElement('div');
            n.className = 'meta-name';
            n.textContent = displayName;
            container.appendChild(n);
        }
        container.appendChild(this.renderLetterboxAuthor(handle, this.profileUrl(item)));
        if (caption) {
            const c = document.createElement('div');
            c.className = 'meta-caption';
            c.textContent = caption;
            container.appendChild(c);
        }
        if (sourceId) {
            const s = document.createElement('div');
            s.className = 'meta-source';
            s.textContent = sourceId;
            container.appendChild(s);
        }
        if (original) {
            const a = document.createElement('a');
            a.className = 'meta-open';
            a.href = original;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = 'Open original ↗';
            a.addEventListener('click', (e) => e.stopPropagation());
            container.appendChild(a);
        }
        return container;
    }

    private renderLetterboxSlide(): Node {
        const container = document.createElement('div');
        container.className = this.cwGated() ? 'scroll-slide cw-gated' : 'scroll-slide';
        const mediaWrap = document.createElement('div');
        mediaWrap.className = 'media-wrap';
        mediaWrap.inert = this.cwGated();
        mediaWrap.appendChild(this.renderMedia());
        container.append(mediaWrap, this.renderLetterboxMeta());
        const cwRow = this.renderCwRow();
        if (cwRow) container.appendChild(cwRow);
        return container;
    }

    private subtitleText(): string | null {
        const item = this._item!;
        return item.metaLine ?? (item.date ? timeAgo(item.date) : null);
    }

    private renderSubtitle(): Node | null {
        const subtitle = this.subtitleText();
        if (!subtitle) return null;
        const row = document.createElement('div');
        row.className = 'meta-row';
        const span = document.createElement('span');
        span.className = 'meta-text';
        span.textContent = subtitle;
        row.appendChild(span);
        return row;
    }

    private renderOriginalLink(): Node | null {
        const item = this._item!;
        const original = safeUrl(item.originalUrl ?? null);
        if (!original) return null;
        const a = document.createElement('a');
        a.className = 'open-link';
        a.href = original;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = 'Open original ↗';
        return a;
    }

    private renderStandardSlide(): Node {
        const item = this._item!;
        const isVideo = classifyScrollItem(item) === 'video';
        const container = document.createElement('div');
        container.className = this.cwGated() ? 'scroll-slide cw-gated' : 'scroll-slide';

        const mediaWrap = document.createElement('div');
        mediaWrap.className = 'media-wrap';
        mediaWrap.inert = this.cwGated();
        mediaWrap.appendChild(this.renderMedia());
        container.appendChild(mediaWrap);

        const linkChip = this.renderLinkChip();
        if (linkChip) container.appendChild(linkChip);

        const overlay = document.createElement('div');
        overlay.className = `slide-overlay${isVideo ? ' video' : ''}${this._expanded ? ' expanded' : ''}`;

        const bar = document.createElement('div');
        bar.className = 'overlay-bar';

        const subtitle = this.renderSubtitle();
        if (subtitle) bar.appendChild(subtitle);

        const actions = document.createElement('div');
        actions.className = 'overlay-actions';

        const stats = this.renderStats();
        if (stats) actions.appendChild(stats);

        const origLink = this.renderOriginalLink();
        if (origLink) actions.appendChild(origLink);

        const expandBtn = document.createElement('button');
        expandBtn.className = 'expand-button';
        expandBtn.setAttribute('aria-label', this._expanded ? 'Collapse post info' : 'Show post info');
        expandBtn.innerHTML = this._expanded ? COLLAPSE_ICON : EXPAND_ICON;
        expandBtn.addEventListener('click', () => this.toggleExpanded());
        actions.appendChild(expandBtn);

        bar.appendChild(actions);
        overlay.appendChild(bar);

        if (this._expanded) {
            const title = document.createElement('h3');
            title.className = 'slide-title';
            title.textContent = item.title;
            overlay.appendChild(title);
        }

        container.appendChild(overlay);
        const cwRow = this.renderCwRow();
        if (cwRow) container.appendChild(cwRow);
        return container;
    }

    /** Toggle the overlay in place so the media node survives an expand/collapse. */
    private syncExpanded(): void {
        const overlay = this.root.querySelector('.slide-overlay');
        if (!overlay) return;
        overlay.classList.toggle('expanded', this._expanded);
        const button = overlay.querySelector('.expand-button') as HTMLButtonElement | null;
        if (button) {
            button.setAttribute('aria-label', this._expanded ? 'Collapse post info' : 'Show post info');
            button.innerHTML = this._expanded ? COLLAPSE_ICON : EXPAND_ICON;
        }
        const existing = overlay.querySelector('.slide-title');
        if (this._expanded) {
            if (existing) {
                existing.textContent = this._item.title;
            } else {
                const title = document.createElement('h3');
                title.className = 'slide-title';
                title.textContent = this._item.title;
                overlay.appendChild(title);
            }
        } else {
            existing?.remove();
        }
    }

    protected override render(): void {
        if (this._item !== this.renderedItem) {
            this.renderedItem = this._item;
            const node = this.isLetterbox() ? this.renderLetterboxSlide() : this.renderStandardSlide();
            this.setContent(node);
        }
        this.syncExpanded();
        const video = this.root.querySelector('vsc-media-video') as ScrollMediaVideo | null;
        if (video) {
            video.active = this._active;
            video.autoAdvance = this._autoAdvance;
        }
    }
}

customElements.define('vsc-scroll-slide', ScrollSlide);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-scroll-slide': ScrollSlide;
    }
}
