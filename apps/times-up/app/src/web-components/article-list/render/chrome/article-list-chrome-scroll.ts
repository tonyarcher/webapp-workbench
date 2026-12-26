import type { Virtualizer } from '@tanstack/virtual-core';
import { interestingWordMapOf } from '../../interesting/article-list-interesting';
import { groupIsUnread } from '../../../../services/feeds/article-dedup';
import { append, el } from '../../interaction/article-list-dom';
import type { ArticleListRenderHost } from '../article-list-render';
import { renderCardRow, renderHeadlineRow, renderRow } from '../article-list-render-rows';
import { keywordPreferenceScoreMap } from '../../../keyword-pill/keyword-pill';
import { actionButton } from './article-list-chrome-toolbar';
import type { Article } from '../../../../packages/core/types';

type VirtualItems = ReturnType<Virtualizer<HTMLDivElement, HTMLDivElement>['getVirtualItems']>;

type SignedRow = HTMLElement & { rowSignature?: string };

/** Identity tokens for article objects: a patched article is a new object,
 * so its token changes and its row rebuilds. Unchanged articles keep theirs. */
const articleTokens = new WeakMap<object, number>();
let nextArticleToken = 1;

function articleToken(article: Article): number {
    let token = articleTokens.get(article);
    if (token === undefined) {
        token = nextArticleToken++;
        articleTokens.set(article, token);
    }
    return token;
}

function keywordPrefsKey(): string {
    const prefs = keywordPreferenceScoreMap();
    const parts = Object.entries(prefs).map(([key, score]) => `${key}:${score}`);
    parts.sort();
    return parts.join(',');
}

function articleSignature(
    host: ArticleListRenderHost,
    article: Article,
    index: number,
    showFeed: boolean,
    prefsKey: string,
): string {
    // Excerpt text is deliberately absent: it arrives asynchronously while
    // scrolling, and including it rebuilt the whole row (images included) the
    // moment it landed. Reused rows patch excerpt text in place instead.
    const parts = [
        String(articleToken(article)),
        host.savedArticleIds.has(article.id) ? 'saved' : '',
        host.selectedIds.includes(article.id) ? 'picked' : '',
        host.cursor === index ? 'cursor' : '',
        showFeed ? `${host.feedTitle(article.feedId) ?? ''}|${host.feedIcon(article.feedId) ?? ''}` : '',
        prefsKey,
    ];
    if (host.highlightsOn) {
        parts.push(
            String(host.isHighlightOpen(article.id)),
            String(host.highlightLoading(article.id)),
            JSON.stringify(host.highlightResult(article.id) ?? null),
        );
    }
    return parts.join('\u0000');
}

function rowSignature(
    host: ArticleListRenderHost,
    articles: Article[],
    firstIndex: number,
    showFeed: boolean,
    prefsKey: string,
): string {
    // The view kind and feed-label visibility change the row's DOM structure,
    // so they belong to the signature: a cards row must never be reused as a
    // detailed row (or headline) after a view switch.
    const prefix = `${host.listView}|${showFeed ? 'feed' : 'nofeed'}|${host.cols}`;
    const parts = articles.map((article, i) => articleSignature(host, article, firstIndex + i, showFeed, prefsKey));
    return `${prefix}\u0001${parts.join('\u0001')}`;
}

/** Update excerpt text inside a reused row, at the position each row shape
 * renders it: cards ahead of .meta in .grid-card-body; detailed/medium after
 * .summary in .detail-text (before duplicates/highlights); headline after
 * .row-top in the row itself (before highlights). */
function patchExcerpts(row: HTMLElement, host: ArticleListRenderHost, articles: Article[]): void {
    for (const article of articles) {
        const card = row.querySelector(`[data-article-id="${CSS.escape(article.id)}"]`);
        if (!card) continue;
        const text = host.rowExcerpt(article.id);
        const sibling = card.nextElementSibling;
        const existing =
            card.querySelector('.row-excerpt') ?? (sibling?.classList.contains('row-excerpt') ? sibling : null);
        if (!text) {
            existing?.remove();
            continue;
        }
        if (existing) {
            if (existing.textContent !== text) existing.textContent = text;
            continue;
        }
        const excerpt = el('div', 'row-excerpt', text);
        const gridBody = card.querySelector('.grid-card-body');
        const detailText = card.querySelector('.detail-text');
        if (gridBody) {
            const meta = gridBody.querySelector(':scope .meta');
            if (meta) gridBody.insertBefore(excerpt, meta);
            else gridBody.appendChild(excerpt);
        } else if (detailText) {
            const anchor =
                detailText.querySelector(':scope .dup-members') ?? detailText.querySelector(':scope .row-highlights');
            if (anchor) detailText.insertBefore(excerpt, anchor);
            else detailText.appendChild(excerpt);
        } else {
            const parent = card.parentElement;
            if (!parent) continue;
            const anchor = parent.querySelector(':scope .row-highlights');
            parent.insertBefore(excerpt, anchor ?? card.nextSibling);
        }
    }
}

/** Rows mounted by the previous paint, keyed by virtual index. A paint whose
 * rows carry the same signature reuses the DOM node: rebuilding a card also
 * rebuilds its lazy-img, so the image flashed its placeholder and repainted
 * clipped/stretched for a frame on every scroll-driven paint. */
function reusableRows(scrollEl: HTMLDivElement): Map<number, SignedRow> {
    const rows = new Map<number, SignedRow>();
    for (const node of scrollEl.querySelectorAll<SignedRow>('.viewport .row[data-index]')) {
        const index = Number(node.dataset['index']);
        if (Number.isInteger(index)) rows.set(index, node);
    }
    return rows;
}

export function renderScroll(
    host: ArticleListRenderHost,
    virtualItems: VirtualItems,
    showFeed: boolean,
    scrollEl: HTMLDivElement,
): void {
    scrollEl.style.setProperty('--cols', String(host.cols));
    scrollEl.dataset['density'] = host.density;
    const viewport = el('div', 'viewport');
    viewport.style.height = `${host.virtualizer?.getTotalSize() ?? 0}px`;
    append(viewport, ...renderVirtualRows(host, virtualItems, showFeed, reusableRows(scrollEl)));
    scrollEl.replaceChildren(viewport, ...renderScrollFooter(host).filter((n): n is Node => n !== null));
}

function renderVirtualRows(
    host: ArticleListRenderHost,
    virtualItems: VirtualItems,
    showFeed: boolean,
    reusable: Map<number, SignedRow>,
): Array<Node | null> {
    const prefsKey = keywordPrefsKey();
    if (host.listView === 'cards')
        return virtualItems.map((vi) => renderCardVirtualRow(host, vi, showFeed, reusable, prefsKey));
    return virtualItems.map((vi) => renderListVirtualRow(host, vi, showFeed, reusable, prefsKey));
}

function renderCardVirtualRow(
    host: ArticleListRenderHost,
    vi: { index: number; start: number },
    showFeed: boolean,
    reusable: Map<number, SignedRow>,
    prefsKey: string,
): HTMLElement | null {
    const start = vi.index * host.cols;
    const rowItems = host.items.slice(start, start + host.cols);
    if (!rowItems.length) return null;
    const signature = rowSignature(host, rowItems, start, showFeed, prefsKey);
    const mounted = reusable.get(vi.index);
    if (mounted && mounted.rowSignature === signature) {
        mounted.style.transform = `translateY(${vi.start}px)`;
        patchExcerpts(mounted, host, rowItems);
        return mounted;
    }
    const row = el('div', 'row cards') as SignedRow;
    row.rowSignature = signature;
    row.setAttribute('data-row', String(vi.index));
    // The virtualizer measures rows by data-index; without it every card row
    // falls back to the estimate and taller cards overlap the next row.
    row.setAttribute('data-index', String(vi.index));
    row.style.transform = `translateY(${vi.start}px)`;
    for (let c = 0; c < rowItems.length; c += 1) {
        const article = rowItems[c];
        if (article) row.appendChild(renderCardRow(host, article, showFeed, start + c));
    }
    return row;
}

function renderListVirtualRow(
    host: ArticleListRenderHost,
    vi: { index: number; start: number },
    showFeed: boolean,
    reusable: Map<number, SignedRow>,
    prefsKey: string,
): HTMLElement | null {
    const article = host.items[vi.index];
    if (!article) return null;
    const signature = rowSignature(host, [article], vi.index, showFeed, prefsKey);
    const mounted = reusable.get(vi.index);
    if (mounted && mounted.rowSignature === signature) {
        mounted.style.transform = `translateY(${vi.start}px)`;
        patchExcerpts(mounted, host, [article]);
        return mounted;
    }
    const picked = host.selectedIds.includes(article.id);
    // pointer-only: the row body opens the article on pointer; keyboard users open it
    // with the title button. Shift+click selects a range.
    const row = el(
        'div',
        `row ${host.listView === 'headline' ? 'headline' : ''} ${article.read ? 'read' : ''} ${
            vi.index === host.cursor ? 'selected' : ''
        } ${picked ? 'picked' : ''}`,
    ) as SignedRow;
    row.rowSignature = signature;
    row.setAttribute('data-index', String(vi.index));
    row.dataset['articleId'] = article.id;
    row.style.transform = `translateY(${vi.start}px)`;
    row.addEventListener('click', (e: MouseEvent) => host.onRowClick(e, vi.index));
    const content =
        host.listView === 'headline'
            ? renderHeadlineRow(host, article, showFeed, vi.index)
            : renderRow(host, article, showFeed, vi.index);
    append(row, content);
    return row;
}

function renderScrollFooter(host: ArticleListRenderHost): Array<Node | null> {
    const undo = host.mutedHidden > 0 && host.canUndoMute();
    const mutedNote =
        !host.loading && host.mutedHidden > 0
            ? el(
                  'p',
                  'empty-note',
                  `${host.mutedHidden} article${host.mutedHidden === 1 ? '' : 's'} hidden by mute filters.`,
              )
            : null;
    const undoBtn =
        !host.loading && undo
            ? (() => {
                  const p = el('p', 'empty-note');
                  p.appendChild(actionButton('btn', 'Undo mute change', () => host.onUndoMute()));
                  return p;
              })()
            : null;
    const nodes: Array<Node | null> = [];
    if (host.loading) nodes.push(el('div', 'end', 'Loading…'));
    if (!host.loading && host.items.length) {
        const markEnd = el('div', 'mark-end');
        const markBtn = el('button', 'mark-end-btn', 'Mark shown as read');
        markBtn.disabled = !host.items.some((a) => groupIsUnread(a));
        markBtn.addEventListener('click', host.onMarkShownRead.bind(host));
        markEnd.appendChild(markBtn);
        nodes.push(markEnd);
    }
    if (!host.loading && !host.items.length) {
        const empty = el('div', 'empty');
        empty.appendChild(el('p', undefined, emptyText(host)));
        append(empty, mutedNote, undoBtn);
        nodes.push(empty);
    }
    if (host.library.error && host.view.kind !== 'feed') {
        const empty = el('div', 'empty');
        empty.appendChild(document.createTextNode('Could not load your feeds. '));
        empty.appendChild(actionButton('btn', 'Retry', host.onRetryLibrary.bind(host)));
        nodes.push(empty);
    }
    return nodes;
}

function emptyText(host: ArticleListRenderHost): string {
    if (host.priorityOnly) {
        return host.priorityHidden > 0
            ? 'No must-read articles in this view. Turn off Must-read only to see everything.'
            : 'No must-read articles in this view.';
    }
    if (!host.interestingActive())
        return emptyTextFor(host.unreadOnly, host.hideRead, false, false, host.mutedHidden, host.canUndoMute());
    if (host.unreadOnly || host.hideRead)
        return emptyTextFor(host.unreadOnly, host.hideRead, true, false, host.mutedHidden, host.canUndoMute());
    const learned = Object.keys(interestingWordMapOf(host.items)).length > 0;
    return emptyTextFor(false, false, true, learned, host.mutedHidden, host.canUndoMute());
}

/**
 * Pure empty-state copy so the two unread filters cannot be confused: the
 * "just marked as read" case names itself instead of blaming "Unread only".
 */
export function emptyTextFor(
    unreadOnly: boolean,
    hideRead: boolean,
    interesting: boolean,
    hasSignal = false,
    mutedHidden = 0,
    canUndoMute = false,
): string {
    if (mutedHidden > 0 && canUndoMute) {
        return interesting
            ? 'All matching articles are hidden by your latest mute filter.'
            : 'All articles in this view are hidden by your latest mute filter.';
    }
    if (hideRead && !unreadOnly) return 'Nothing unread here — the shown articles were just marked as read.';
    if (unreadOnly || hideRead) return 'Nothing unread here — "Unread only" is filtering this view.';
    if (interesting && hasSignal) return 'Nothing meets this selectivity — lower it to see more.';
    if (interesting) return 'Nothing here yet. Star articles to teach this view what you like.';
    if (mutedHidden > 0) return 'No articles to show here.';
    return 'No articles yet. Hit Refresh to sync this view.';
}
