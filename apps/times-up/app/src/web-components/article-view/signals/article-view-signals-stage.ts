import type { Article, AskResult } from '../../../packages/core/types';
import { refreshKeyLines as refreshKeyLinesAction } from '../chrome/article-view-actions';
import { nativeShare as nativeShareAction } from './article-view-share';
import { SimilarView } from '../../similar-view/similar-view';
import {
    refreshSavedState as refreshSavedStateAction,
    onToggleKeyLines as onToggleKeyLinesAction,
    ensureRichContent as ensureRichContentAction,
    toggleCompanionAction,
} from '../chrome/article-view-actions';
import { ArticleViewReadingStage } from '../reading/article-view-reading-stage';

export abstract class ArticleViewSignalsStage extends ArticleViewReadingStage {
    refreshSavedState = (): Promise<void> => refreshSavedStateAction(this as never);

    protected relatedView(): SimilarView {
        if (!this.similarView) {
            this.similarView = new SimilarView();
            this.similarView.addEventListener('close', () => {
                this.similarOpen = false;
                this.paint();
                this.focus();
            });
        }
        return this.similarView;
    }

    openSimilar(): void {
        this.similarOpen = true;
        this.overflowOpen = false;
        this.paint();
    }

    nativeShare(a: Article, link: string): Promise<void> {
        return nativeShareAction(a, link);
    }

    onToggleKeyLines(): void {
        onToggleKeyLinesAction(this as never);
    }

    refreshKeyLines(): Promise<void> {
        return refreshKeyLinesAction(this as never);
    }

    ensureRichContent(a: Article): Promise<void> {
        return ensureRichContentAction(this as never, a);
    }

    onToggleCompanion = (): void => toggleCompanionAction(this as never);

    onOpenCompanionResult = (result: AskResult): void => this.openClusterMember(result.articleId);
}
