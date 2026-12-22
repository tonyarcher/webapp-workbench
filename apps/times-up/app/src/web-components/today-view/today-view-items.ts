import { safeHttpUrl } from '../../services/feeds/parser';
import { articleImage } from '../../services/content/image';
import { articleVideo, watchUrlFor } from '../../services/content/video';
import { domainOf } from '../../services/url';
import { formatDate } from '../../packages/util/dates';
import { readMinutes } from '../../packages/util/reading-time';
import type { Article, Feed } from '../../packages/core/types';
import type { TodayListView } from '../../services/brief/today-settings';
import { bookmarkButton as buildBookmarkButton, starButton as buildStarButton } from './today-view-actions';
import { chevronIcon, cleanSummary, element, updateExpandHandle } from './today-view-dom';
import { excerptsApi } from '../../services/api/articles/api-excerpts';
import { LazyMedia } from '../lazy-media';
import '../lazy-img/lazy-img';
import '../video-header/video-header';

export interface TodayViewLike {
    feeds: Feed[];
    savedIds: Set<string>;
    generation: number;
    isConnected: boolean;
    root: HTMLDivElement | null;
    openArticle(article: Article): void;
}

export function renderTodayItem(host: TodayViewLike, article: Article, view: TodayListView): HTMLElement {
    if (view === 'medium') return medium(host, article);
    if (view === 'cards') return card(host, article);
    if (view === 'headline') return headline(host, article);
    return detailed(host, article);
}

export function unreadDot(article: Article): HTMLElement | null {
    return article.read === 0 ? element('span', 'unread-dot') : null;
}

export function titleButton(host: TodayViewLike, article: Article, className: string): HTMLElement {
    const button = element('button', `${className} title-open`, article.title);
    button.addEventListener('click', (e) => {
        e.stopPropagation();
        host.openArticle(article);
    });
    return button;
}

function starButton(host: TodayViewLike, article: Article, className = 'star'): HTMLElement {
    return buildStarButton(host as never, article, className);
}

function bookmarkButton(host: TodayViewLike, article: Article): HTMLElement {
    return buildBookmarkButton(host as never, article);
}

export function meta(host: TodayViewLike, article: Article): HTMLElement {
    const row = element('div', 'meta');
    const feed = host.feeds.find((f) => f.id === article.feedId);
    if (feed) row.appendChild(element('span', 'feed-label', feed.title));
    row.appendChild(element('span', undefined, domainOf(article.link)));
    row.appendChild(element('span', undefined, formatDate(article.published)));
    if (article.author) row.appendChild(element('span', undefined, `by ${article.author}`));
    const link = safeHttpUrl(article.link);
    if (link) {
        const a = element('a', 'orig-link', 'original ↗');
        a.href = link;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        row.appendChild(a);
    }
    return row;
}

export function medium(host: TodayViewLike, article: Article): HTMLElement {
    // pointer-only: the row body opens on pointer; the title button is the keyboard path.
    const row = element('article', `medium-row ${article.read ? 'read' : ''}`);
    row.addEventListener('click', () => host.openArticle(article));
    const copy = element('div', 'medium-copy');
    const eyebrow = element('div', 'medium-eyebrow');
    const dot = unreadDot(article);
    if (dot) eyebrow.appendChild(dot);
    const feed = host.feeds.find((f) => f.id === article.feedId);
    if (feed) eyebrow.appendChild(element('span', 'feed-label', feed.title));
    eyebrow.appendChild(element('span', undefined, domainOf(article.link)));
    eyebrow.appendChild(element('span', undefined, formatDate(article.published)));
    const top = element('div', 'medium-top');
    top.appendChild(titleButton(host, article, 'medium-title'));
    copy.appendChild(eyebrow);
    copy.appendChild(top);
    const summary = cleanSummary(article.summary);
    if (summary) copy.appendChild(element('p', 'medium-summary', summary));
    const footer = element('div', 'medium-footer');
    const minutes = readMinutes(article.content, article.summary, article.bodyWords);
    if (minutes > 0) footer.appendChild(element('span', 'read-time', `${minutes} min read`));
    const link = safeHttpUrl(article.link);
    if (link) {
        const a = element('a', 'orig-link', 'original ↗');
        a.href = link;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.addEventListener('click', (e) => e.stopPropagation());
        footer.appendChild(a);
    }
    copy.appendChild(footer);
    row.appendChild(copy);
    const media = element('div', 'medium-media');
    const image = articleImage(article, feed?.icon);
    media.appendChild(new LazyMedia('medium-img', article, image).build());
    row.appendChild(media);
    const actions = element('div', 'medium-actions');
    actions.appendChild(starButton(host, article, 'star star-overlay'));
    actions.appendChild(bookmarkButton(host, article));
    row.appendChild(actions);
    let expandHandle: HTMLButtonElement | undefined;
    if (summary || article.content) {
        const expand = element('button', 'expand-handle');
        expandHandle = expand;
        expand.type = 'button';
        expand.disabled = true;
        expand.dataset['direction'] = 'down';
        expand.appendChild(chevronIcon('down'));
        expand.setAttribute('aria-label', 'Show more');
        expand.setAttribute('aria-expanded', 'false');
        expand.addEventListener('click', (e) => {
            e.stopPropagation();
            const expanded = row.classList.toggle('expanded');
            const direction = expanded ? 'up' : 'down';
            expand.dataset['direction'] = direction;
            expand.replaceChildren(chevronIcon(direction));
            expand.setAttribute('aria-label', expanded ? 'Show less' : 'Show more');
            expand.setAttribute('aria-expanded', String(expanded));
        });
        row.appendChild(expand);
        updateExpandHandle(row, expand);
    }
    if (!summary) void excerptInto(host, copy, article, 'row-excerpt medium-excerpt', expandHandle);
    return row;
}

export function detailed(host: TodayViewLike, article: Article): HTMLElement {
    // pointer-only: the row body opens on pointer; the title button is the keyboard path.
    const row = element('div', `row ${article.read ? 'read' : ''}`);
    row.addEventListener('click', () => host.openArticle(article));
    const body = element('div', 'detail-body');
    const image = articleImage(article);
    if (image) {
        const img = element('img', 'detail-img');
        img.src = image;
        img.alt = '';
        img.loading = 'lazy';
        body.appendChild(img);
    }
    const text = element('div', 'detail-text');
    const top = element('div', 'row-top');
    const dot = unreadDot(article);
    if (dot) top.appendChild(dot);
    top.appendChild(titleButton(host, article, 'title'));
    top.appendChild(starButton(host, article));
    text.appendChild(top);
    text.appendChild(meta(host, article));
    const detailSummary = cleanSummary(article.summary);
    if (detailSummary) text.appendChild(element('div', 'summary', detailSummary));
    body.appendChild(text);
    row.appendChild(body);
    void excerptInto(host, row, article);
    return row;
}

export function headline(host: TodayViewLike, article: Article): HTMLElement {
    // pointer-only: the row body opens on pointer; the title button is the keyboard path.
    const row = element('div', `row headline ${article.read ? 'read' : ''}`);
    row.addEventListener('click', () => host.openArticle(article));
    const top = element('div', 'row-top');
    const dot = unreadDot(article);
    if (dot) top.appendChild(dot);
    const feed = host.feeds.find((f) => f.id === article.feedId);
    if (feed) top.appendChild(element('span', 'feed-label', feed.title));
    top.appendChild(titleButton(host, article, 'title'));
    top.appendChild(element('span', 'headline-date', formatDate(article.published)));
    top.appendChild(starButton(host, article));
    row.appendChild(top);
    return row;
}

export function card(host: TodayViewLike, article: Article): HTMLElement {
    // pointer-only: the card body opens on pointer; the title button is the keyboard path.
    const card = element('div', `grid-card ${article.read ? 'read' : ''}`);
    card.addEventListener('click', () => host.openArticle(article));
    const media = element('div', 'grid-card-media');
    const video = articleVideo(article);
    const link = safeHttpUrl(article.link);
    if (video) {
        const header = document.createElement('video-header') as HTMLElement & {
            video: typeof video;
            videoTitle: string;
            videoLink: string | undefined;
        };
        header.className = 'grid-card-img';
        header.video = video;
        header.videoTitle = article.title;
        header.videoLink = watchUrlFor(video, link);
        media.appendChild(header);
    } else {
        const feed = host.feeds.find((f) => f.id === article.feedId);
        media.appendChild(new LazyMedia('grid-card-img', article, articleImage(article, feed?.icon)).build());
    }
    card.appendChild(media);
    const body = element('div', 'grid-card-body');
    const titleRow = element('div', 'grid-card-title-row');
    const dot = unreadDot(article);
    if (dot) titleRow.appendChild(dot);
    titleRow.appendChild(titleButton(host, article, 'grid-card-title'));
    titleRow.appendChild(starButton(host, article));
    body.appendChild(titleRow);
    const cardSummary = cleanSummary(article.summary);
    if (cardSummary) body.appendChild(element('div', 'grid-card-summary', cardSummary));
    body.appendChild(meta(host, article));
    card.appendChild(body);
    void excerptInto(host, card, article);
    return card;
}

export async function excerptInto(
    host: TodayViewLike,
    target: HTMLElement,
    article: Article,
    className = 'row-excerpt',
    handle?: HTMLButtonElement,
): Promise<void> {
    const gen = host.generation;
    try {
        const text = await excerptsApi.article(article.id);
        if (gen !== host.generation || !host.isConnected || !text) return;
        const node = element('div', className, text);
        target.appendChild(node);
        if (handle) updateExpandHandle(handle.parentElement ?? node, handle);
    } catch {
        // Excerpt is optional; the row keeps its compact shape.
    }
}
