import { noteOriginal } from '../../../packages/data/mutations';
import { groupIsStarred } from '../../../services/feeds/article-dedup';
import { sanitizeHtml, safeHttpUrl } from '../../../services/feeds/parser';
import { articleVideo } from '../../../services/content/video';
import { domainOf } from '../../../services/url';
import { formatDate } from '../../../packages/util/dates';
import { readMinutes } from '../../../packages/util/reading-time';
import type { Article } from '../../../packages/core/types';
import { append, appendSanitized, el } from '../interaction/article-list-dom';
import {
    clearSlideshowAuto,
    currentSlideshowArticle,
    openSlideshowOriginal,
    scheduleSlideshowAuto,
    slideshowNext,
    slideshowPrev,
    toggleSlideshowRead,
    toggleSlideshowSave,
    toggleSlideshowStar,
} from './article-list-slideshow';
import '../../video-header/video-header';
import { shareButtons } from './article-list-slideshow-share';

const PERCENT = 100;

export interface SlideshowRenderHost {
    items: Article[];
    slideshowIndex: number;
    slideshowAutoAdvance: boolean;
    savedArticleIds: Set<string>;
    loading: boolean;
}

export interface SlideshowRenderActions {
    next(): void;
    prev(): void;
    toggleAutoAdvance(): void;
    toggleStar(): void;
    toggleRead(): void;
    toggleSave(): void;
    openOriginal(): void;
    exit(): void;
}

export function renderSlideshow(host: SlideshowRenderHost, actions: SlideshowRenderActions): HTMLElement {
    const article = host.items[host.slideshowIndex];
    if (!article) {
        const empty = el('div', 'slideshow-empty');
        empty.appendChild(el('p', undefined, host.loading ? 'Loading…' : 'No articles in this view.'));
        return empty;
    }
    const total = host.items.length;
    const pos = host.slideshowIndex + 1;
    const progressPct = total > 0 ? Math.round((pos / total) * PERCENT) : 0;
    const link = safeHttpUrl(article.link);
    const video = articleVideo(article);
    const minutes = readMinutes(article.content, article.summary, article.bodyWords);
    const saved = host.savedArticleIds.has(article.id);

    const root = el('div', 'slideshow');
    root.setAttribute('aria-label', 'Slideshow view');
    const head = el('div', 'slideshow-head');

    const progressRow = el('div', 'slideshow-progress-row');
    progressRow.appendChild(el('span', 'slideshow-pos', `${pos} / ${total}`));
    const progress = el('div', 'slideshow-progress');
    progress.setAttribute('aria-hidden', 'true');
    const progressFill = document.createElement('span');
    progressFill.style.width = `${progressPct}%`;
    progress.appendChild(progressFill);
    progressRow.appendChild(progress);
    const autoLabel = el('label', 'slideshow-auto');
    const auto = document.createElement('input');
    auto.type = 'checkbox';
    auto.checked = host.slideshowAutoAdvance;
    auto.addEventListener('change', actions.toggleAutoAdvance);
    autoLabel.appendChild(auto);
    autoLabel.appendChild(document.createTextNode(' Auto-next'));
    progressRow.appendChild(autoLabel);
    progressRow.appendChild(actionButton('btn', 'Exit slideshow', actions.exit));
    head.appendChild(progressRow);

    const actionsBar = el('div', 'slideshow-actions');
    actionsBar.setAttribute('role', 'toolbar');
    actionsBar.setAttribute('aria-label', 'Article actions');
    const prev = actionButton('btn', '← Prev', actions.prev);
    prev.disabled = host.slideshowIndex <= 0;
    const next = actionButton('btn', 'Next →', actions.next);
    next.disabled = host.slideshowIndex >= total - 1 && !host.loading;
    actionsBar.appendChild(prev);
    actionsBar.appendChild(next);
    actionsBar.appendChild(
        actionButton(
            groupIsStarred(article) ? 'btn starred' : 'btn',
            groupIsStarred(article) ? '★ Unstar' : '☆ Star',
            actions.toggleStar,
        ),
    );
    actionsBar.appendChild(actionButton('btn', article.read ? 'Keep unread' : 'Mark read', actions.toggleRead));
    const save = actionButton('btn', saved ? '🔖 Saved' : '🔖 Save for later', actions.toggleSave);
    save.setAttribute('aria-pressed', String(saved));
    actionsBar.appendChild(save);
    if (link) {
        const original = document.createElement('a');
        original.className = 'btn primary';
        original.href = link;
        original.target = '_blank';
        original.rel = 'noopener noreferrer';
        original.textContent = 'Open original ↗';
        original.addEventListener('click', () => noteOriginal(article.id, article.title));
        actionsBar.appendChild(original);
    }
    head.appendChild(actionsBar);
    if (link) {
        const share = el('div', 'slideshow-share');
        share.appendChild(shareButtons(article, link));
        head.appendChild(share);
    }
    root.appendChild(head);

    const body = el('div', 'slideshow-body');
    const articleEl = document.createElement('article');
    articleEl.className = 'slideshow-article';
    const h1 = document.createElement('h1');
    if (link) {
        const titleLink = document.createElement('a');
        titleLink.href = link;
        titleLink.target = '_blank';
        titleLink.rel = 'noopener noreferrer';
        titleLink.textContent = article.title;
        titleLink.addEventListener('click', () => noteOriginal(article.id, article.title));
        h1.appendChild(titleLink);
    } else {
        h1.textContent = article.title;
    }
    articleEl.appendChild(h1);
    const meta = el('div', 'slideshow-meta');
    append(
        meta,
        el('span', undefined, domainOf(article.link) || 'unknown source'),
        el('span', undefined, formatDate(article.published)),
        article.author ? el('span', undefined, `by ${article.author}`) : null,
        minutes > 0 ? el('span', undefined, `${minutes} min read`) : null,
    );
    articleEl.appendChild(meta);
    if (video) {
        const header = document.createElement('video-header');
        header.className = 'slideshow-video';
        (header as unknown as { mode: string }).mode = 'embed';
        (header as unknown as { video: typeof video }).video = video;
        (header as unknown as { videoTitle: string }).videoTitle = article.title;
        articleEl.appendChild(header);
    }
    const sanitized = article.content ? sanitizeHtml(article.content) : '';
    if (sanitized) {
        const content = el('div', 'slideshow-content');
        appendSanitized(content, sanitized);
        articleEl.appendChild(content);
    } else if (article.summary) {
        articleEl.appendChild(el('div', 'slideshow-content', article.summary));
    } else {
        articleEl.appendChild(el('p', 'slideshow-content', 'No content available for this article.'));
    }
    body.appendChild(articleEl);
    root.appendChild(body);
    return root;
}

function actionButton(className: string, text: string, onClick: EventListener): HTMLButtonElement {
    const button = el('button', className, text);
    button.addEventListener('click', onClick);
    return button;
}

export function renderSlideshowSection(
    host: SlideshowRenderHost & { cursor: number; setListView(v: string): void },
): HTMLElement {
    return renderSlideshow(host, {
        next: () => slideshowNext(host as never),
        prev: () => slideshowPrev(host as never),
        toggleAutoAdvance: () => {
            host.slideshowAutoAdvance = !host.slideshowAutoAdvance;
            if (host.slideshowAutoAdvance) scheduleSlideshowAuto(host as never);
            else clearSlideshowAuto(host as never);
        },
        toggleStar: () => void toggleSlideshowStar(host as never),
        toggleRead: () => void toggleSlideshowRead(host as never),
        toggleSave: () => void toggleSlideshowSave(host as never),
        openOriginal: () => openSlideshowOriginal(currentSlideshowArticle(host as never)),
        exit: () => {
            host.cursor = host.slideshowIndex;
            host.setListView('detailed');
        },
    });
}
