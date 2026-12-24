import { safeHttpUrl } from '../../../../services/feeds/parser';
import { articleImage } from '../../../../services/content/image';
import { articleVideo, watchUrlFor } from '../../../../services/content/video';

import { domainOf } from '../../../../services/url';
import { formatDate } from '../../../../packages/util/dates';
import type { Article } from '../../../../packages/core/types';
import { append, el } from '../../interaction/article-list-dom';
import { highlightArgs, renderRowHighlights, type RowHighlightRenderState } from '../article-list-render-highlights';
import { groupIsUnread } from '../../../../services/feeds/article-dedup';
import { coverageBadge } from '../article-list-render-dedup';
import { renderRowExcerpt } from '../article-list-render-excerpts';
import { articleKeywordsOf } from '../../../../services/discover/keywords';
import { keywordPreferenceScoreMap, renderKeywordPill } from '../../../keyword-pill/keyword-pill';
import type { ArticleListRenderHost } from '../article-list-render';
import { LazyMedia } from '../../../lazy-media';
import { cardActions } from './article-list-row-buttons';

import { openButton, qualityBadge, correctionBadge } from './article-list-row-badges';

const CARD_KEYWORD_COUNT = 3;

function cardKeywords(article: Article): HTMLElement | null {
    const top = articleKeywordsOf(
        article.title,
        article.summary,
        article.content,
        keywordPreferenceScoreMap(),
        CARD_KEYWORD_COUNT,
    );
    if (!top.length) return null;
    const row = el('div', 'card-keywords');
    row.setAttribute('aria-label', 'Key terms');
    for (const keyword of top) row.appendChild(renderKeywordPill(keyword.word));
    return row;
}

export function cardRowTemplate(
    article: Article,
    showFeed: boolean,
    feedTitle: string | undefined,
    feedIcon: string | undefined,
    selected: boolean,
    picked: boolean,
    onStar: (e: Event, article: Article) => void,
    onOpen: (e: MouseEvent, article: Article) => void,
    excerpt?: string | null,
    saved = false,
    onSave?: (e: Event, article: Article) => void,
    highlight?: RowHighlightRenderState,
): HTMLElement {
    const link = safeHttpUrl(article.link);
    const video = articleVideo(article);
    const image = video ? undefined : articleImage(article, feedIcon);
    const card = el(
        'article',
        `grid-card ${!groupIsUnread(article) ? 'read' : ''} ${selected ? 'selected' : ''} ${picked ? 'picked' : ''}`,
    );
    card.dataset['articleId'] = article.id;
    const media = el('div', 'grid-card-media');
    media.addEventListener('click', (e: MouseEvent) => {
        if ((e.target as HTMLElement).closest('button')) return;
        onOpen(e, article);
    });
    if (video) {
        const header = document.createElement('video-header');
        header.className = 'grid-card-img';
        (header as unknown as { video: typeof video }).video = video;
        (header as unknown as { videoTitle: string }).videoTitle = article.title;
        (header as unknown as { videoLink: string | undefined }).videoLink = watchUrlFor(video, link);
        media.appendChild(header);
    } else {
        media.appendChild(new LazyMedia('grid-card-img', article, image).build());
    }
    media.appendChild(cardActions(article, saved, onStar, onSave));
    card.appendChild(media);
    const body = el('div', 'grid-card-body');
    const titleRow = el('div', 'grid-card-title-row');
    titleRow.appendChild(openButton(article, 'grid-card-title title-open', onOpen));
    body.appendChild(titleRow);
    append(body, cardKeywords(article), renderRowExcerpt(excerpt));
    const meta = el('div', 'meta');
    append(
        meta,
        showFeed && feedTitle
            ? (() => {
                  const feed = el('button', 'feed-label', feedTitle);
                  feed.type = 'button';
                  feed.addEventListener('click', (e) => {
                      e.stopPropagation();
                      void import('../../../../packages/core/router').then(({ navigate }) => {
                          navigate({ kind: 'feed', id: article.feedId });
                      });
                  });
                  return feed;
              })()
            : null,
        coverageBadge(article),
        link
            ? (() => {
                  const anchor = document.createElement('a');
                  anchor.className = 'meta-domain';
                  anchor.href = link;
                  anchor.target = '_blank';
                  anchor.rel = 'noopener noreferrer';
                  anchor.textContent = domainOf(article.link);
                  return anchor;
              })()
            : el('span', 'meta-domain', domainOf(article.link)),
        el('span', 'meta-date', formatDate(article.published)),
        qualityBadge(article),
        correctionBadge(article),
    );
    body.appendChild(meta);
    if (highlight?.open) body.appendChild(renderRowHighlights(highlight));
    card.appendChild(body);
    return card;
}

export function renderCardRow(host: ArticleListRenderHost, article: Article, showFeed: boolean, index: number) {
    return cardRowTemplate(
        article,
        showFeed,
        host.feedTitle(article.feedId),
        host.feedIcon(article.feedId),
        index === host.cursor,
        host.selectedIds.includes(article.id),
        (e, a) => {
            void host.onStar(e, a);
        },
        (e, _a) => host.onRowClick(e, index),
        host.rowExcerpt(article.id),
        host.savedArticleIds.has(article.id),
        (_e, a) => {
            void host.onSaveArticle(a);
        },
        highlightArgs(host, article.id),
    );
}
