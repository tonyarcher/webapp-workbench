import { interestingWordMapOf } from '../../interesting/article-list-interesting';
import { groupIsUnread } from '../../../../services/feeds/article-dedup';
import { append, el } from '../../interaction/article-list-dom';
import type { ArticleListRenderHost } from '../article-list-render';
import { renderCardRow, renderHeadlineRow, renderRow } from '../article-list-render-rows';
import { keywordPreferenceScoreMap } from '../../../keyword-pill/keyword-pill';
import { actionButton } from './article-list-chrome-toolbar';
import type { Article } from '../../../../packages/core/types';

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
    // Excerpt text is prefetched with the page and can land just after the
    // first paint; include it so rows pick up the text in one rebuild. Once
    // cached it never changes during scroll.
    const parts = [
        String(articleToken(article)),
        host.rowExcerpt(article.id) ?? '',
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

/** Rows mounted by the previous paint, keyed by virtual index. A paint whose
 * rows carry the same signature reuses the DOM node: rebuilding a card also
 * rebuilds its lazy-img, so the image flashed its placeholder and repainted
 * clipped/stretched for a frame on every scroll-driven paint. */
function reusableRows(viewport: HTMLElement): Map<number, SignedRow> {
    const rows = new Map<number, SignedRow>();
    for (const node of viewport.querySelectorAll<SignedRow>('.row[data-index]')) {
        const index = Number(node.dataset['index']);
        if (Number.isInteger(index)) rows.set(index, node);
    }
    return rows;
}

/** Reuse the stable viewport so rows keep their DOM identity across paints.
 * Replacing the scroll container's children disconnected every lazy-img and
 * reconnected it, which flashed every image on each repaint. */
function ensureViewport(scrollEl: HTMLDivElement): HTMLDivElement {
    const existing = scrollEl.querySelector<HTMLDivElement>(':scope > .viewport');
    if (existing) return existing;
    const viewport = document.createElement('div') as HTMLDivElement;
    viewport.className = 'viewport';
    scrollEl.insertBefore(viewport, scrollEl.firstChild);
    return viewport;
}

function reconcileRows(viewport: HTMLElement, rows: Array<Node | null>): void {
    const wanted = rows.filter((node): node is HTMLElement => node instanceof HTMLElement);
    let current = viewport.firstElementChild as HTMLElement | null;
    for (const row of wanted) {
        if (current === row) {
            current = current.nextElementSibling as HTMLElement | null;
            continue;
        }
        viewport.insertBefore(row, current);
    }
    while (current) {
        const next = current.nextElementSibling as HTMLElement | null;
        current.remove();
        current = next;
    }
}

function replaceFooter(scrollEl: HTMLDivElement, viewport: HTMLElement, footer: Node[]): void {
    let node = viewport.nextSibling;
    while (node) {
        const next = node.nextSibling;
        node.remove();
        node = next;
    }
    for (const item of footer) scrollEl.appendChild(item);
}

export function renderScroll(host: ArticleListRenderHost, showFeed: boolean, scrollEl: HTMLDivElement): void {
    scrollEl.style.setProperty('--cols', String(host.cols));
    scrollEl.dataset['density'] = host.density;
    const viewport = ensureViewport(scrollEl);
    const rows = renderAllRows(host, showFeed, reusableRows(viewport));
    reconcileRows(viewport, rows);
    replaceFooter(
        scrollEl,
        viewport,
        renderScrollFooter(host).filter((n): n is Node => n !== null),
    );
}

function renderAllRows(
    host: ArticleListRenderHost,
    showFeed: boolean,
    reusable: Map<number, SignedRow>,
): Array<Node | null> {
    const prefsKey = keywordPrefsKey();
    if (host.listView === 'cards') {
        const rowCount = Math.ceil(host.items.length / Math.max(1, host.cols));
        return Array.from({ length: rowCount }, (_, index) =>
            renderCardRowNode(host, index, showFeed, reusable, prefsKey),
        );
    }
    return host.items.map((_article, index) => renderListRowNode(host, index, showFeed, reusable, prefsKey));
}

function renderCardRowNode(
    host: ArticleListRenderHost,
    index: number,
    showFeed: boolean,
    reusable: Map<number, SignedRow>,
    prefsKey: string,
): HTMLElement | null {
    const start = index * host.cols;
    const rowItems = host.items.slice(start, start + host.cols);
    if (!rowItems.length) return null;
    const signature = rowSignature(host, rowItems, start, showFeed, prefsKey);
    const mounted = reusable.get(index);
    if (mounted && mounted.rowSignature === signature) return mounted;
    const row = el('div', 'row cards') as SignedRow;
    row.rowSignature = signature;
    row.setAttribute('data-row', String(index));
    row.setAttribute('data-index', String(index));
    for (let c = 0; c < rowItems.length; c += 1) {
        const article = rowItems[c];
        if (article) row.appendChild(renderCardRow(host, article, showFeed, start + c));
    }
    return row;
}

function renderListRowNode(
    host: ArticleListRenderHost,
    index: number,
    showFeed: boolean,
    reusable: Map<number, SignedRow>,
    prefsKey: string,
): HTMLElement | null {
    const article = host.items[index];
    if (!article) return null;
    const signature = rowSignature(host, [article], index, showFeed, prefsKey);
    const mounted = reusable.get(index);
    if (mounted && mounted.rowSignature === signature) return mounted;
    const picked = host.selectedIds.includes(article.id);
    // pointer-only: the row body opens the article on pointer; keyboard users open it
    // with the title button. Shift+click selects a range.
    const row = el(
        'div',
        `row ${host.listView === 'headline' ? 'headline' : ''} ${article.read ? 'read' : ''} ${
            index === host.cursor ? 'selected' : ''
        } ${picked ? 'picked' : ''}`,
    ) as SignedRow;
    row.rowSignature = signature;
    row.setAttribute('data-index', String(index));
    row.dataset['articleId'] = article.id;
    row.addEventListener('click', (e: MouseEvent) => host.onRowClick(e, index));
    const content =
        host.listView === 'headline'
            ? renderHeadlineRow(host, article, showFeed, index)
            : renderRow(host, article, showFeed, index);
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
