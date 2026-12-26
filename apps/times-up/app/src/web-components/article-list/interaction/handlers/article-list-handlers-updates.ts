import { setInterestingHideRead } from '../../../../services/interests/interesting-counts';
import { invalidateInterestingBatch } from '../../../../services/interests/interesting-counts-refresh';
import { applyStep, needsLibrary, refreshFeedSetKey } from '../../loading/article-list-loading';
import { libraryArrived, viewChanged } from '../../loading/article-list-load-state';
import { markAboveViewport } from '../article-list-selection';
import { loadViewSettingsFor } from '../../view/article-list-settings';
import type { Article, View } from '../../../../packages/core/types';

function withGroupFlags(a: Article): Article {
    return a;
}

function patchArticleInItems(
    items: Article[],
    id: string,
    patch: Partial<Article>,
): { items: Article[]; changed: boolean } {
    return patchArticlesInItems(items, new Set([id]), patch);
}

function patchArticlesInItems(
    items: Article[],
    ids: Set<string>,
    patch: Partial<Article>,
): { items: Article[]; changed: boolean } {
    let changed = false;
    const matches = (target: Article): boolean => Object.entries(patch).some(([k, v]) => (target as any)[k] !== v);
    const next = items.map((a) => {
        const patchSelf = ids.has(a.id) && matches(a);
        const dups = a.duplicates;
        const patchDups = dups?.some((d) => ids.has(d.id) && matches(d)) ?? false;
        if (!patchSelf && !patchDups) return a;
        changed = true;
        const patched: Article = patchSelf ? { ...a, ...patch } : a;
        if (!patchDups || !dups) return withGroupFlags(patched);
        const nextDups = dups.map((d) => (ids.has(d.id) && matches(d) ? { ...d, ...patch } : d));
        return withGroupFlags({ ...patched, duplicates: nextDups });
    });
    return { items: changed ? next : items, changed };
}

export function onArticleStarred(host: any, e: Event): void {
    const { id, starred } = (e as CustomEvent<{ id: string; starred: boolean }>).detail;
    const res = patchArticleInItems(host.items, id, { starred });
    if (res.changed) {
        host.items = res.items;
        host.requestUpdate();
    }
}

type ArticleReadDetail = string | { id: string; read: 0 | 1 } | { ids: string[]; read: 0 | 1 };

export function onArticleRead(host: any, e: Event): void {
    const detail = (e as CustomEvent<ArticleReadDetail>).detail;
    const ids = typeof detail === 'string' ? [detail] : 'ids' in detail ? detail.ids : [detail.id];
    const read = typeof detail === 'string' ? 1 : detail.read;
    // One patch and one repaint for a whole claimed batch, not one per row:
    // a repaint rebuilds every visible card, images included.
    const res = patchArticlesInItems(host.items, new Set(ids), { read: read as 0 | 1 });
    if (res.changed) {
        host.items = res.items;
        host.requestUpdate();
    }
}

export function syncInterestingCount(host: any, changed: Map<string, unknown>): void {
    const view = host.view as View;
    if (view.kind !== 'interesting') {
        if (host.interestingHideReadFolderId) {
            setInterestingHideRead(host.interestingHideReadFolderId, false);
            host.interestingHideReadFolderId = null;
        }
        return;
    }
    if (host.interestingHideReadFolderId && host.interestingHideReadFolderId !== view.id) {
        setInterestingHideRead(host.interestingHideReadFolderId, false);
    }
    host.interestingHideReadFolderId = view.id;
    if (changed.has('hideRead') && host.hideRead) invalidateInterestingBatch(view.id);
    setInterestingHideRead(view.id, host.hideRead);
}

export function currentViewKey(host: any): string {
    const strict = host.view.kind === 'interesting' ? `|strict:${host.interestingStrictness}` : '';
    const search = host.view.kind === 'search' ? `|search:${host.searchScope}` : '';
    return `${JSON.stringify(host.view)}|${host.unreadOnly}|${host.sort}|${host.listView}|${host.pageSize}|priority:${host.priorityOnly}${strict}${search}`;
}

export function handleUpdate(host: any, viewKey: string): void {
    if (viewKey !== host.lastViewKey) {
        loadViewSettingsFor(host);
        host.lastViewKey = currentViewKey(host);
        void applyStep(host, viewChanged(host.loadState, needsLibrary(host), host.library.data !== undefined));
        return;
    }
    if (host.loadState.phase === 'awaiting-library' && host.library.data) {
        void applyStep(host, libraryArrived(host.loadState));
        return;
    }
    refreshFeedSetKey(host);
}

export function onScroll(host: any): void {
    if (host.markOnScroll) void markAboveViewport(host);
    // Scrolling does not load more: manual Refresh owns page fetches so the
    // reader does not flood the API while someone is just reading.
}
