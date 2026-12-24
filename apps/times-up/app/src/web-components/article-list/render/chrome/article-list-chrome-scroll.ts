import type { Virtualizer } from '@tanstack/virtual-core';
import { interestingWordMapOf } from '../../interesting/article-list-interesting';
import { groupIsUnread } from '../../../../services/feeds/article-dedup';
import { append, el } from '../../interaction/article-list-dom';
import type { ArticleListRenderHost } from '../article-list-render';
import { renderCardRow, renderHeadlineRow, renderRow } from '../article-list-render-rows';
import { actionButton } from './article-list-chrome-toolbar';

type VirtualItems = ReturnType<Virtualizer<HTMLDivElement, HTMLDivElement>['getVirtualItems']>;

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
    append(viewport, ...renderVirtualRows(host, virtualItems, showFeed));
    scrollEl.replaceChildren(viewport, ...renderScrollFooter(host).filter((n): n is Node => n !== null));
}

function renderVirtualRows(
    host: ArticleListRenderHost,
    virtualItems: VirtualItems,
    showFeed: boolean,
): Array<Node | null> {
    if (host.listView === 'cards') return virtualItems.map((vi) => renderCardVirtualRow(host, vi, showFeed));
    return virtualItems.map((vi) => renderListVirtualRow(host, vi, showFeed));
}

function renderCardVirtualRow(
    host: ArticleListRenderHost,
    vi: { index: number; start: number },
    showFeed: boolean,
): HTMLElement | null {
    const start = vi.index * host.cols;
    const rowItems = host.items.slice(start, start + host.cols);
    if (!rowItems.length) return null;
    const row = el('div', 'row cards');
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
): HTMLElement | null {
    const article = host.items[vi.index];
    if (!article) return null;
    const picked = host.selectedIds.includes(article.id);
    // pointer-only: the row body opens the article on pointer; keyboard users open it
    // with the title button. Shift+click selects a range.
    const row = el(
        'div',
        `row ${host.listView === 'headline' ? 'headline' : ''} ${article.read ? 'read' : ''} ${
            vi.index === host.cursor ? 'selected' : ''
        } ${picked ? 'picked' : ''}`,
    );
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
