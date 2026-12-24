import { queryClient, libraryKey } from '../../../../packages/data/query';
import { toastApiError, toastInfo } from '../../../../services/platform/toast';
import { peekMuteUndo, restoreMuteUndo } from '../../../../services/filters/mute-rules';
import { clampInterestingStrictness } from '../../../../services/interests/interesting-words';
import {
    loadInterestingStrictness,
    saveInterestingStrictness,
} from '../../../../services/interests/interesting-settings';
import { loadCatchUpBudget } from '../../../../services/reading/catch-up';
import { markBeforeAction } from '../article-list-actions';
import {
    applyDefaultToAllViews,
    loadViewSettingsFor,
    normalizeViewSettings,
    saveViewSettingsFor,
} from '../../view/article-list-settings';
import { describeFreshness, folderFeedsOf, freshestFetchAt, scopeLabelOf } from '../../view/article-list-view-scope';
import type { ArticleSort, Feed, ListViewType } from '../../../../packages/core/types';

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
        density: host.density,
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
    const next = clampInterestingStrictness((e as CustomEvent<number>).detail);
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
