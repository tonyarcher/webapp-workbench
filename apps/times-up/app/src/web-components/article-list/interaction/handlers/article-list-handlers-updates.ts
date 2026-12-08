import { setInterestingHideRead } from '../../../../services/interests/interesting-counts';
import { invalidateInterestingBatch } from '../../../../services/interests/interesting-counts-refresh';
import { isIdle } from '../../loading/article-list-load-state';
import {
    applyStep,
    canLoadMore,
    loadNextPageAction,
    needsLibrary,
    refreshFeedSetKey,
} from '../../loading/article-list-loading';
import { libraryArrived, viewChanged } from '../../loading/article-list-load-state';
import { markAboveViewport } from '../article-list-selection';
import { loadViewSettingsFor } from '../../view/article-list-settings';
import type { Article, View } from '../../../../packages/core/types';

const NEAR_BOTTOM_PX = 300;

function withGroupFlags(a: Article): Article {
    return a;
}

function patchArticleInItems(
    items: Article[],
    id: string,
    patch: Partial<Article>,
): { items: Article[]; changed: boolean } {
    let changed = false;
    const next = items.map((a) => {
        if (a.id === id) {
            const same = Object.entries(patch).every(([k, v]) => (a as any)[k] === v);
            if (same) return withGroupFlags(a);
            changed = true;
            return withGroupFlags({ ...a, ...patch });
        }
        const dups = a.duplicates;
        if (!dups) return a;
        const idx = dups.findIndex((d) => d.id === id);
        if (idx === -1) return a;
        const same = Object.entries(patch).every(([k, v]) => (dups[idx] as any)[k] === v);
        if (same) return a;
        changed = true;
        const nextDups = dups.slice();
        nextDups[idx] = { ...nextDups[idx]!, ...patch };
        return withGroupFlags({ ...a, duplicates: nextDups });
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

export function onArticleRead(host: any, e: Event): void {
    const detail = (e as CustomEvent<string | { id: string; read: 0 | 1 }>).detail;
    const id = typeof detail === 'string' ? detail : detail.id;
    const read = typeof detail === 'string' ? 1 : detail.read;
    const res = patchArticleInItems(host.items, id, { read: read as 0 | 1 });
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
    if (!isIdle(host.loadState) || !canLoadMore(host)) return;
    const el = host.scrollElRef.value;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - NEAR_BOTTOM_PX) void loadNextPageAction(host);
}
