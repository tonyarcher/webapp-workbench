import { articleVideo, watchUrlFor } from '../../../../services/content/video';
import { readMinutes } from '../../../../packages/util/reading-time';
import { domainOf } from '../../../../services/url';
import { formatDate } from '../../../../packages/util/dates';
import { contentQuality } from '../../../../services/content/content-quality';
import { detectCorrection } from '../../../../services/filters/corrections';
import { headsUpLine } from '../../../../services/alerts/heads-up';
import type { Article } from '../../../../packages/core/types';
import { append, el } from '../../interaction/article-list-dom';
import { highlightToggle, type RowHighlightRenderState } from '../article-list-render-highlights';
import { groupIsUnread } from '../../../../services/feeds/article-dedup';
import { createLazyMedia } from '../../../media-image-fallback';
import { starButton, derankButton } from './article-list-row-buttons';
import { origLink } from './article-list-row-links';

export function dot(): HTMLSpanElement {
    return el('span', 'unread-dot');
}

export function headsUp(article: Article): HTMLElement | null {
    const text = headsUpLine(article);
    if (!text) return null;
    const line = el('p', 'heads-up', text);
    line.setAttribute('data-testid', 'heads-up-line');
    return line;
}

export function popSpan(): HTMLSpanElement {
    const pop = el('span', 'pop', '🔥');
    pop.title = 'Trending in your feeds';
    return pop;
}

export function feedLabel(feedTitle: string | undefined): HTMLSpanElement | null {
    return feedTitle ? el('span', 'feed-label', feedTitle) : null;
}

export function detailMedia(
    video: ReturnType<typeof articleVideo>,
    image: string | undefined,
    article: Article,
    link: string | undefined,
): HTMLElement | null {
    if (video?.posters.length) {
        const header = document.createElement('video-header');
        header.className = 'detail-img detail-video';
        (header as unknown as { video: typeof video }).video = video;
        (header as unknown as { videoTitle: string }).videoTitle = article.title;
        (header as unknown as { videoLink: string | undefined }).videoLink = watchUrlFor(video, link);
        return header;
    }
    if (image) return createLazyMedia('detail-img', article, image);
    if (video) {
        const header = document.createElement('video-header');
        header.className = 'detail-img detail-video';
        (header as unknown as { video: typeof video }).video = video;
        (header as unknown as { videoTitle: string }).videoTitle = article.title;
        (header as unknown as { videoLink: string | undefined }).videoLink = watchUrlFor(video, link);
        return header;
    }
    return null;
}

export function openButton(article: Article, className: string, onOpen: (e: MouseEvent, article: Article) => void) {
    const button = el('button', className, article.title);
    button.addEventListener('click', (e: MouseEvent) => {
        e.stopPropagation();
        onOpen(e, article);
    });
    return button;
}

export function detailTitleRow(
    article: Article,
    popular: boolean,
    onStar: (e: Event, article: Article) => void,
    onOpen: (e: MouseEvent, article: Article) => void,
): HTMLElement {
    const row = el('div', 'row-top');
    append(
        row,
        groupIsUnread(article) ? dot() : null,
        popular ? popSpan() : null,
        openButton(article, 'title title-open', onOpen),
        derankButton(article),
        starButton(article, onStar),
    );
    return row;
}

export function qualityBadge(article: Article): HTMLElement | null {
    const quality = contentQuality(article);
    if (!quality) return null;
    const badge = el('span', `quality-badge quality-${quality.kind}`, quality.label);
    badge.title = `${quality.label}: this row may not be finishable.`;
    return badge;
}

export function correctionBadge(article: Article): HTMLElement | null {
    const signal = detectCorrection(article);
    if (!signal) return null;
    const badge = el('span', `correction-badge correction-${signal.kind}`, signal.label);
    badge.title = `${signal.label}: matched \u201c${signal.matched}\u201d.`;
    return badge;
}

export function detailMeta(
    article: Article,
    showFeed: boolean,
    feedTitle: string | undefined,
    link: string | undefined,
    highlight?: RowHighlightRenderState,
    coverage?: HTMLElement | null,
): HTMLElement {
    const meta = el('div', 'meta');
    const minutes = readMinutes(article.content, article.summary, article.bodyWords);
    const children: Array<Node | null> = [
        showFeed ? feedLabel(feedTitle) : null,
        coverage ?? null,
        el('span', 'meta-domain', domainOf(article.link)),
        el('span', 'meta-date', formatDate(article.published)),
        minutes > 0 ? el('span', 'meta-time', `${minutes} min read`) : null,
        article.author ? el('span', 'meta-author', `by ${article.author}`) : null,
        qualityBadge(article),
        correctionBadge(article),
        highlightToggle(minutes, highlight),
        link ? origLink(link) : null,
    ];
    append(meta, ...children);
    return meta;
}
