import { queryClient, libraryKey } from '../../../packages/data/query';
import { toastApiError, toastInfo } from '../../../services/platform/toast';
import { peekMuteUndo, restoreMuteUndo } from '../../../services/filters/mute-rules';
import { setInterestingHideRead } from '../../../services/interests/interesting-counts';
import { invalidateInterestingBatch } from '../../../services/interests/interesting-counts-refresh';
import { clampInterestingStrictness } from '../../../services/interests/interesting-words';
import { loadInterestingStrictness, saveInterestingStrictness } from '../../../services/interests/interesting-settings';
import { loadCatchUpBudget } from '../../../services/reading/catch-up';
import { isIdle } from '../loading/article-list-load-state';
import {
    applyStep,
    canLoadMore,
    loadNextPageAction,
    needsLibrary,
    refreshFeedSetKey,
} from '../loading/article-list-loading';
import { libraryArrived, viewChanged } from '../loading/article-list-load-state';
import { markBeforeAction } from './article-list-actions';
import { markAboveViewport } from './article-list-selection';
import {
    applyDefaultToAllViews,
    loadViewSettingsFor,
    normalizeViewSettings,
    saveViewSettingsFor,
} from '../view/article-list-settings';
import { describeFreshness, folderFeedsOf, freshestFetchAt, scopeLabelOf } from '../view/article-list-view-scope';
import type { Article, ArticleSort, Feed, ListViewType, View } from '../../../packages/core/types';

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

export function loadViewSettings(host: any): void {
    loadViewSettingsFor(host);
    host.catchUpBudget = loadCatchUpBudget(host.view);
    if (host.view.kind === 'interesting') host.interestingStrictness = loadInterestingStrictness(host.view.id);
}

export function saveViewSettings(host: any): void {
    saveViewSettingsFor(host);
}

/** The Advanced menu's contextual "make this the default everywhere" action. */
export function applyAllViewsAction(host: any): void {
    const settings = normalizeViewSettings({
        listView: host.listView,
        sort: host.sort,
        pageSize: host.pageSize,
        maxCardCols: host.maxCardCols,
        unreadOnly: host.unreadOnly,
        hideRead: host.view?.kind === 'interesting' ? host.hideRead : false,
        markOnScroll: host.markOnScroll,
        priorityOnly: host.priorityOnly,
    });
    applyDefaultToAllViews(settings);
    window.dispatchEvent(new CustomEvent('view-settings-changed'));
    toastInfo('Applied this view to all views');
}

/** Toolbar and shortcut mutators: each writes its setting, then persists the per-view prefs. */
export function toggleUnread(host: any): void {
    if (host.view?.kind === 'interesting') {
        // Interesting ranks a bounded recent batch; server-side unreadOnly starves it.
        // Hide-read is the client-side equivalent.
        host.hideRead = !host.hideRead;
        saveViewSettings(host);
        void host.reset();
        return;
    }
    host.unreadOnly = !host.unreadOnly;
    saveViewSettings(host);
}

export function togglePriorityOnly(host: any): void {
    host.priorityOnly = !host.priorityOnly;
    saveViewSettings(host);
}

export function setListViewPref(host: any, listView: ListViewType): void {
    host.listView = listView;
    saveViewSettings(host);
    host.updateCols();
}

export function setSortPref(host: any, sort: ArticleSort): void {
    host.sort = sort;
    saveViewSettings(host);
}

export function onInterestingStrictness(host: any, e: Event): void {
    if (host.view.kind !== 'interesting') return;
    const next = clampInterestingStrictness(Number((e.target as HTMLInputElement).value));
    host.interestingStrictness = next;
    saveInterestingStrictness(host.view.id, next);
}

export async function onMarkBefore(host: any, e: Event): Promise<void> {
    const cutoff = (e as CustomEvent<number | null>).detail;
    host.advancedOpen = false;
    if (host.marking) return;
    host.marking = true;
    toastInfo('Marking articles as read — this takes a while on large libraries.');
    try {
        await markBeforeAction(host, cutoff);
    } catch (err) {
        console.error('mark-before failed', err);
        toastApiError(err, 'Could not mark articles as read. Check your connection and try again.');
    } finally {
        host.marking = false;
    }
}

export function onUndoMute(): void {
    if (!restoreMuteUndo()) return;
    toastInfo('Mute filter change undone');
    window.dispatchEvent(new CustomEvent('mute-rules-changed'));
}

export function canUndoMute(): boolean {
    return peekMuteUndo() !== null;
}

export function scopeLabel(host: any): string {
    return scopeLabelOf(host.view, host.library.data);
}

export function freshnessLabel(host: any): string {
    return describeFreshness(freshestFetchAt(host.view, host.library.data), Date.now());
}

export function folderFeeds(host: any): Feed[] {
    return folderFeedsOf(host.view, host.library.data);
}

export function onRetryLibrary(): void {
    void queryClient.invalidateQueries({ queryKey: libraryKey });
}
