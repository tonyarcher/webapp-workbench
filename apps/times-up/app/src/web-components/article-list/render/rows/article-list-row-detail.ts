import { safeHttpUrl } from '../../../../services/feeds/parser';
import { articleImage } from '../../../../services/content/image';
import { articleVideo } from '../../../../services/content/video';
import { readMinutes } from '../../../../packages/util/reading-time';
import { formatDate } from '../../../../packages/util/dates';
import type { Article } from '../../../../packages/core/types';
import { append, el } from '../../interaction/article-list-dom';
import {
    highlightArgs,
    highlightToggle,
    renderRowHighlights,
    type RowHighlightRenderState,
} from '../article-list-render-highlights';
import { groupIsUnread } from '../../../../services/feeds/article-dedup';
import { coverageBadge, duplicateMembers } from '../article-list-render-dedup';
import { renderRowExcerpt } from '../article-list-render-excerpts';
import type { ArticleListRenderHost } from '../article-list-render';
import { POPULARITY_THRESHOLD, derankButton, starButton } from './article-list-row-buttons';
import {
    dot,
    headsUp,
    popSpan,
    feedLabel,
    detailMedia,
    openButton,
    detailTitleRow,
    qualityBadge,
    correctionBadge,
    detailMeta,
} from './article-list-row-badges';

export function detailRowTemplate(
    article: Article,
    showFeed: boolean,
    feedTitle: string | undefined,
    feedIcon: string | undefined,
    onStar: (e: Event, article: Article) => void,
    onOpen: (e: MouseEvent, article: Article) => void,
    highlight?: RowHighlightRenderState,
    excerpt?: string | null,
    resolveFeedTitle?: (feedId: string) => string | undefined,
): HTMLElement {
    const popular = article.popularity >= POPULARITY_THRESHOLD;
    const link = safeHttpUrl(article.link);
    const video = articleVideo(article);
    const image = articleImage(article, feedIcon);
    const body = el('div', 'detail-body');
    body.dataset['articleId'] = article.id;
    const media = detailMedia(video, image, article, link);
    if (media) body.appendChild(media);
    const text = el('div', 'detail-text');
    append(text, headsUp(article));
    append(text, detailTitleRow(article, popular, onStar, onOpen));
    append(text, detailMeta(article, showFeed, feedTitle, link, highlight, coverageBadge(article)));
    if (article.summary) text.appendChild(el('div', 'summary', article.summary));
    append(text, renderRowExcerpt(excerpt));
    append(text, resolveFeedTitle ? duplicateMembers(article, resolveFeedTitle) : null);
    if (highlight?.open) text.appendChild(renderRowHighlights(highlight));
    body.appendChild(text);
    return body;
}

export function headlineRowTemplate(
    article: Article,
    showFeed: boolean,
    feedTitle: string | undefined,
    onStar: (e: Event, article: Article) => void,
    onOpen: (e: MouseEvent, article: Article) => void,
    highlight?: RowHighlightRenderState,
    excerpt?: string | null,
): DocumentFragment {
    const popular = article.popularity >= POPULARITY_THRESHOLD;
    const minutes = readMinutes(article.content, article.summary, article.bodyWords);
    const row = el('div', 'row-top');
    row.dataset['articleId'] = article.id;
    append(
        row,
        groupIsUnread(article) ? dot() : null,
        popular ? popSpan() : null,
        showFeed ? feedLabel(feedTitle) : null,
        coverageBadge(article),
        openButton(article, 'title title-open', onOpen),
        highlightToggle(minutes, highlight),
        el('span', 'headline-date', `${formatDate(article.published)}${minutes > 0 ? ` · ${minutes} min` : ''}`),
        qualityBadge(article),
        correctionBadge(article),
        derankButton(article),
        starButton(article, onStar),
    );
    const frag = document.createDocumentFragment();
    append(frag, headsUp(article));
    frag.appendChild(row);
    append(frag, renderRowExcerpt(excerpt));
    if (highlight?.open) frag.appendChild(renderRowHighlights(highlight));
    return frag;
}

export function renderRow(host: ArticleListRenderHost, article: Article, showFeed: boolean, index: number) {
    return detailRowTemplate(
        article,
        showFeed,
        host.feedTitle(article.feedId),
        host.feedIcon(article.feedId),
        (e, a) => void host.onStar(e, a),
        (e) => host.onRowClick(e, index),
        highlightArgs(host, article.id),
        host.rowExcerpt(article.id),
        (id) => host.feedTitle(id),
    );
}

export function renderHeadlineRow(host: ArticleListRenderHost, article: Article, showFeed: boolean, index: number) {
    return headlineRowTemplate(
        article,
        showFeed,
        host.feedTitle(article.feedId),
        (e, a) => void host.onStar(e, a),
        (e) => host.onRowClick(e, index),
        highlightArgs(host, article.id),
        host.rowExcerpt(article.id),
    );
}
