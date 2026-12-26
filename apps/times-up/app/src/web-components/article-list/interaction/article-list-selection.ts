import { bulkStar, markShownRead, noteDerank, saveForLater, unsaveForLater } from '../../../packages/data/mutations';
import { toastInfo } from '../../../services/platform/toast';
import type { Article } from '../../../packages/core/types';

/** Selection, bulk actions, and mark-on-scroll. The element keeps the
 * reactive `selectedIds`; everything here mutates an explicit host. */

/** Ids of unread articles above `firstIndex`: what mark-on-scroll claims. */
export function unreadIdsBefore(items: Article[], firstIndex: number): string[] {
    const ids: string[] = [];
    for (const a of items.slice(0, Math.max(0, firstIndex))) {
        if (a.read === 0) ids.push(a.id);
        for (const dup of a.duplicates ?? []) {
            if (dup.read === 0) ids.push(dup.id);
        }
    }
    return ids;
}

interface MarkAboveHost {
    items: Article[];
    lastAutoMark: number;
    markOnScroll: boolean;
    markAboveInFlight?: boolean;
    listView: string;
    cols: number;
    virtualizer?: { getVirtualItems(): Array<{ index: number }> } | null;
}

/** First visible row index, cards-aware (rows hold `cols` articles). */
export function firstVisibleIndex(host: MarkAboveHost): number {
    const first = host.virtualizer?.getVirtualItems()[0]?.index;
    if (first === undefined) return 0;
    return host.listView === 'cards' ? first * Math.max(1, host.cols) : first;
}

/** Mark-on-scroll: everything scrolled past counts as read. One write in
 * flight at a time: scroll events keep arriving during the API call, and each
 * used to start an overlapping call plus one repaint per claimed row, which
 * rebuilt every card (images included) under the reader. After a flight
 * lands, claim whatever the viewport passed in the meantime, once. */
export async function markAboveViewport(host: MarkAboveHost): Promise<void> {
    if (!host.markOnScroll || host.markAboveInFlight) return;
    host.markAboveInFlight = true;
    try {
        for (;;) {
            const first = firstVisibleIndex(host);
            if (first <= host.lastAutoMark) break;
            const before = host.lastAutoMark;
            host.lastAutoMark = await markAboveAction(host, first);
            if (host.lastAutoMark === before) break;
        }
    } finally {
        host.markAboveInFlight = false;
    }
}

/** One batched read event per write, so listeners patch and repaint once
 * instead of once per claimed article. */
function emitArticlesRead(ids: string[], read: 0 | 1): void {
    window.dispatchEvent(new CustomEvent('article-read', { detail: { ids, read } }));
}

interface ListHost {
    items: Article[];
    lastAutoMark: number;
}

interface SelectionHost extends ListHost {
    selectedIds: string[];
    selectAnchor: number;
    cursor: number;
}

export function setAnchor(host: SelectionHost, index: number): void {
    host.selectAnchor = index;
}

/** Ids currently selected, in list order. */
export function selectedItems(host: { items: Article[]; selectedIds: string[] }): Article[] {
    const ids = new Set(host.selectedIds);
    return host.items.filter((a) => ids.has(a.id));
}

export function toggleSelectAction(host: SelectionHost, index: number): void {
    const article = host.items[index];
    if (!article) return;
    const ids = new Set(host.selectedIds);
    if (ids.has(article.id)) ids.delete(article.id);
    else ids.add(article.id);
    host.selectedIds = [...ids];
    host.selectAnchor = index;
    host.cursor = index;
}

export function selectRangeAction(host: SelectionHost, index: number): void {
    let anchor = host.selectAnchor >= 0 ? host.selectAnchor : host.cursor;
    if (anchor < 0) anchor = index;
    const from = Math.max(0, Math.min(anchor, index));
    const ids = new Set(host.selectedIds);
    for (let i = from; i <= Math.max(anchor, index) && i < host.items.length; i++) {
        const id = host.items[i]?.id;
        if (id) ids.add(id);
    }
    host.selectedIds = [...ids];
    host.selectAnchor = index;
    host.cursor = index;
}

export function clearSelectionAction(host: SelectionHost): void {
    host.selectedIds = [];
    host.selectAnchor = -1;
}

export function rowClickAction(host: SelectionHost, e: MouseEvent, index: number): void {
    if (e.shiftKey) {
        e.preventDefault();
        selectRangeAction(host, index);
    }
}

export async function markAboveAction(host: ListHost, firstIndex: number): Promise<number> {
    // Advance only on a confirmed write: a failed write stays unclaimed so
    // the next scroll retries it instead of painting rows read that are not.
    if (firstIndex <= host.lastAutoMark) return host.lastAutoMark;
    const ids = unreadIdsBefore(host.items, firstIndex);
    if (!ids.length) {
        host.lastAutoMark = firstIndex;
        return host.lastAutoMark;
    }
    if (!(await markShownRead(ids))) return host.lastAutoMark;
    host.lastAutoMark = firstIndex;
    emitArticlesRead(ids, 1);
    return host.lastAutoMark;
}

export async function bulkMarkReadAction(host: SelectionHost & { clearSelection(): void }): Promise<void> {
    const ids = selectedItems(host).map((a) => a.id);
    if (!ids.length) return;
    // Keep the selection on failure so the reader can retry the same bulk action.
    if (!(await markShownRead(ids))) return;
    emitArticlesRead(ids, 1);
    host.clearSelection();
}

export async function bulkStarAction(
    host: SelectionHost & { clearSelection(): void; requestUpdate(): void },
): Promise<void> {
    const targets = selectedItems(host).map((a) => ({ id: a.id, title: a.title }));
    if (!targets.length) return;
    // Keep the selection on failure so the same bulk action can be retried.
    if (!(await bulkStar(targets))) return;
    const starred = new Set(targets.map((t) => t.id));
    host.items = host.items.map((a) => (starred.has(a.id) ? { ...a, starred: true } : a));
    host.requestUpdate();
    host.clearSelection();
}

export function bulkDerankAction(host: SelectionHost & { clearSelection(): void }): void {
    for (const item of selectedItems(host)) noteDerank(item.id, item.title, true);
    host.clearSelection();
}

export async function saveArticleForLaterAction(article: Article, saved: boolean): Promise<boolean> {
    const ok = saved ? await unsaveForLater(article.id) : await saveForLater(article.id);
    if (ok) toastInfo(saved ? 'Article removed from saved' : '1 article saved for later');
    return ok;
}

interface SavedArticleHost {
    savedArticleIds: Set<string>;
}

export async function toggleArticleSavedAction(host: SavedArticleHost, article: Article): Promise<void> {
    const wasSaved = host.savedArticleIds.has(article.id);
    if (!(await saveArticleForLaterAction(article, wasSaved))) return;
    const saved = new Set(host.savedArticleIds);
    if (wasSaved) saved.delete(article.id);
    else saved.add(article.id);
    host.savedArticleIds = saved;
}
