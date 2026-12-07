import { ArticleListLoadingStage } from '../loading/article-list-loading-stage';
import { updateCols as updateColsLayout } from './article-list-layout';
import { feedTitleOf, viewTitleOf } from './article-list-view-scope';
import {
    freshnessLabel as freshnessLabelHost,
    loadViewSettings as loadViewSettingsHost,
    saveViewSettings as saveViewSettingsHost,
    scopeLabel as scopeLabelHost,
    onMarkBefore as onMarkBeforeHost,
} from '../interaction/article-list-host-handlers';

export abstract class ArticleListViewStage extends ArticleListLoadingStage {
    updateCols(): void {
        updateColsLayout(this as never);
    }

    loadViewSettings(): void {
        loadViewSettingsHost(this);
    }

    saveViewSettings(): void {
        saveViewSettingsHost(this);
    }

    viewTitle(): string {
        return viewTitleOf(this.view, this.library.data);
    }

    feedTitle(feedId: string): string | undefined {
        return feedTitleOf(feedId, this.library.data);
    }

    feedIcon(feedId: string): string | undefined {
        return this.library.data?.feeds.find((f) => f.id === feedId)?.icon;
    }

    async onMarkBefore(e: Event): Promise<void> {
        await onMarkBeforeHost(this as never, e);
    }
    scopeLabel(): string {
        return scopeLabelHost(this);
    }

    freshnessLabel(): string {
        return freshnessLabelHost(this);
    }
}
