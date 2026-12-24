import { ArticleListViewStage } from '../view/article-list-view-stage';
import { openArticleAction } from './article-list-actions';
import { revealArticleAction } from './article-list-targets';
import { bulkDerankAction, bulkMarkReadAction, bulkStarAction, clearSelectionAction } from './article-list-selection';
import { onRowClickAction, toggleSelectCursorAction, toggleStarCursorAction } from '../loading/article-list-cursor';
import { showShortcutsAction } from './article-list-keyboard';
import {
    advancedDensityAction,
    advancedMarkScrollAction,
    advancedUnreadAction,
    onSearchQueryAction,
    onSearchScopeAction,
    toggleAdvancedAction,
} from '../view/article-list-advanced';
import type { Article, ArticleSort, ListViewType } from '../../../packages/core/types';
import {
    applyAllViewsAction,
    setListViewPref as setListViewPrefHost,
    setSortPref as setSortPrefHost,
    toggleUnread as toggleUnreadHost,
} from './article-list-host-handlers';

export class ArticleListInteractionStage extends ArticleListViewStage {
    revealArticle(article: Article): void {
        revealArticleAction(this as never, article);
    }

    async openArticle(article: Article): Promise<void> {
        await openArticleAction(this as never, article);
    }

    showShortcuts(): void {
        showShortcutsAction();
    }

    toggleStarCursor(): void {
        toggleStarCursorAction(this as never);
    }

    toggleUnread(): void {
        toggleUnreadHost(this);
    }

    setListView(listView: ListViewType): void {
        setListViewPrefHost(this, listView);
    }

    setSort = (sort: ArticleSort): void => setSortPrefHost(this, sort);

    onRowClick(e: MouseEvent, index: number): void {
        onRowClickAction(this as never, e, index);
    }

    toggleSelectCursor(): void {
        toggleSelectCursorAction(this as never);
    }

    clearSelection(): void {
        clearSelectionAction(this as never);
    }

    async onBulkMarkRead(): Promise<void> {
        await bulkMarkReadAction(this as never);
    }

    async onBulkStar(): Promise<void> {
        await bulkStarAction(this as never);
    }

    async onBulkDerank(): Promise<void> {
        bulkDerankAction(this as never);
        this.requestUpdate();
    }

    onApplyAllViews(): void {
        applyAllViewsAction(this);
    }

    onToggleAdvanced = (e: Event): void => toggleAdvancedAction(this as never, e);

    onAdvancedUnread = (e: Event): void => advancedUnreadAction(this as never, e);

    onAdvancedMarkScroll = (e: Event): void => advancedMarkScrollAction(this as never, e);

    onAdvancedDensity = (e: Event): void => advancedDensityAction(this as never, e);

    onSearchQuery = (q: string): void => onSearchQueryAction(this, q);

    onSearchScope = (scope: string): void => onSearchScopeAction(this, scope);
}
