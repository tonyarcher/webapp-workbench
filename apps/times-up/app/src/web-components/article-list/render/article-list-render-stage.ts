import { ArticleListInterestingStage } from '../interesting/article-list-interesting-stage';
import { toggleRowHighlight } from './article-list-row-highlights';
import type { RowHighlight } from '../../../packages/core/types';

export abstract class ArticleListRenderStage extends ArticleListInterestingStage {
    rowExcerpt(articleId: string): string | null | undefined {
        return this.rowExcerpts[articleId];
    }

    isHighlightOpen(articleId: string): boolean {
        return !!this.rowHighlights.open[articleId];
    }

    highlightResult(articleId: string): RowHighlight | null | undefined {
        return this.rowHighlights.data[articleId];
    }

    highlightLoading(articleId: string): boolean {
        return !!this.rowHighlights.loading[articleId];
    }

    onToggleRowHighlight(e: Event, articleId: string): void {
        e.stopPropagation();
        toggleRowHighlight(this as never, articleId);
    }
}
