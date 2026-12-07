import { ArticleListBase } from '../article-list-base';
import { markShownReadAction } from '../interaction/article-list-actions';
import { toggleArticleSavedAction } from '../interaction/article-list-selection';
import { interestingActiveFor } from './article-list-interesting';
import { onStarAction } from './article-list-star-derank';
import { refreshSavedArticles } from '../slideshow/article-list-slideshow';
import type { Article } from '../../../packages/core/types';
import {
    canUndoMute as canUndoMuteHost,
    onInterestingStrictness as onInterestingStrictnessHost,
    onUndoMute as onUndoMuteHost,
} from '../interaction/article-list-host-handlers';

export abstract class ArticleListInterestingStage extends ArticleListBase {
    interestingActive(): boolean {
        return interestingActiveFor(this.view);
    }

    onUndoMute(): void {
        onUndoMuteHost();
    }

    canUndoMute(): boolean {
        return canUndoMuteHost();
    }

    async onStar(e: Event, article: Article): Promise<void> {
        await onStarAction(this as never, e, article);
    }

    onInterestingStrictness(e: Event): void {
        onInterestingStrictnessHost(this, e);
    }

    async onMarkShownRead(): Promise<void> {
        await markShownReadAction(this as never);
    }

    onSaveArticle = (article: Article): Promise<void> => toggleArticleSavedAction(this as never, article);

    onSavedArticlesChanged = (): void => void refreshSavedArticles(this as never);
}
