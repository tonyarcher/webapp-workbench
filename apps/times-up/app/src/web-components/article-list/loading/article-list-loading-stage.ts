import { ArticleListRenderStage } from '../render/article-list-render-stage';
import { fetchLibrary } from '../../../packages/data/query';
import { applyResumeAction, prepareArticleTarget } from '../interaction/article-list-targets';
import {
    applyPendingFeedsRefresh,
    libraryFeedsOf,
    onFeedsRefreshedAction,
    refreshViewAction,
    setRefreshingKey as setRefreshingKeyAction,
} from './article-list-refresh';
import { reinitVirtualizer, resetList } from './article-list-loading';
import { isIdle } from './article-list-load-state';
import { handleKeyDown } from '../interaction/article-list-keyboard';
import { syncScrollBindings as syncScrollBindingsLayout, trackPointerActivity } from '../view/article-list-layout';
import { onToggleDerankAction } from '../interesting/article-list-star-derank';
import { readViewSettings } from '../view/article-list-settings';
import { viewKeyOf, viewRefreshKeyOf } from '../view/article-list-view-scope';
import { virtualizerOptionsFor } from '../view/article-list-virtualizer';
import { handleSlideshowUpdated, handleSlideshowWillUpdate } from '../slideshow/article-list-slideshow';
import type { Feed } from '../../../packages/core/types';
import { syncHighlightsEnabled, type RowHighlightsHost } from '../render/article-list-row-highlights';
import {
    currentViewKey as currentViewKeyHost,
    folderFeeds as folderFeedsHost,
    handleUpdate as handleUpdateHost,
    loadViewSettings as loadViewSettingsHost,
    onArticleRead as onArticleReadHost,
    onArticleStarred as onArticleStarredHost,
    onRetryLibrary as onRetryLibraryHost,
    onScroll as onScrollHost,
    syncInterestingCount as syncInterestingCountHost,
} from '../interaction/article-list-host-handlers';

import { isLoading } from './article-list-load-state';
import { isRefreshing } from './article-list-refresh';

export abstract class ArticleListLoadingStage extends ArticleListRenderStage {
    async refreshTick(): Promise<void> {
        await fetchLibrary();
    }

    onStorage = (e: StorageEvent) => {
        syncHighlightsEnabled(this as unknown as RowHighlightsHost, e.key);
    };

    onHighlightsEnabledChanged = () => {
        syncHighlightsEnabled(this as unknown as RowHighlightsHost, null);
    };

    onMuteRulesChanged = () => void resetList(this as never);

    onViewSettingsChanged = () => {
        loadViewSettingsHost(this);
        this.requestUpdate();
    };

    onPointerActivity = (e: Event) => trackPointerActivity(this as never, e);

    onArticleStarred = (e: Event) => onArticleStarredHost(this, e);

    onArticleRead = (e: Event) => onArticleReadHost(this, e);

    onFeedsRefreshed = () => onFeedsRefreshedAction(this as never);

    onKeyDown = (e: KeyboardEvent) => handleKeyDown(this as never, e);

    onToggleDerank = (e: Event) => onToggleDerankAction(this as never, e);

    willUpdate(changed: Map<string, unknown>): void {
        if (changed.has('view')) {
            this.dwell.flushViewChange();
            this.markOnScroll = readViewSettings()[viewKeyOf(this.view)]?.markOnScroll ?? false;
            (this as unknown as { loadViewSettings(): void }).loadViewSettings();
        }
        prepareArticleTarget(this, changed);
        handleSlideshowWillUpdate(this as never, changed);
        if (this.virtualizer) {
            this.virtualizer.setOptions(virtualizerOptionsFor(this as never));
            this.virtualizer._willUpdate();
        }
    }

    updated(changed: Map<string, unknown>): void {
        if (!this.firstPaintDone) {
            this.firstPaintDone = true;
            reinitVirtualizer(this as never);
            syncScrollBindingsLayout(this as never);
        }
        handleUpdateHost(this as never, currentViewKeyHost(this as never));
        syncInterestingCountHost(this, changed);
        applyPendingFeedsRefresh(this as never, changed);
        handleSlideshowUpdated(this as never, changed);
        syncScrollBindingsLayout(this as never);
        if (isIdle(this.loadState)) applyResumeAction(this as never);
    }

    onRetryLibrary(): void {
        onRetryLibraryHost();
    }

    onScroll = () => {
        onScrollHost(this);
    };

    folderFeeds(): Feed[] {
        return folderFeedsHost(this);
    }

    async reset(): Promise<void> {
        await resetList(this as never);
    }

    onRetryArticles(): void {
        void resetList(this as never);
    }

    setRefreshingKey(key: string, active: boolean): void {
        setRefreshingKeyAction(this as never, key, active);
    }

    libraryFeeds(): Feed[] {
        return libraryFeedsOf(this as never);
    }

    async onRefresh(): Promise<void> {
        await refreshViewAction(this as never, viewRefreshKeyOf(this.view));
    }
    /** True while this view's own refresh job runs. Other folders track their own keys. */
    get refreshing(): boolean {
        return isRefreshing(this as never);
    }

    /** True while a page fetch is in flight or queued; the footer renders "Loading…". */
    get loading(): boolean {
        return isLoading(this.loadState);
    }

    get gen(): number {
        return this.loadState.gen;
    }

    isAlive(): boolean {
        return this.isConnected;
    }
}
