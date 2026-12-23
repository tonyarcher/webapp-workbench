import { safeHttpUrl } from '../../../services/feeds/parser';
import { handleProgressScroll } from './article-view-progress';
import { noteOriginal } from '../../../packages/data/mutations';
import type { GlossaryHit } from '../../../services/discover/glossary';
import type { Article } from '../../../packages/core/types';
import { buildToolbar as buildToolbarNodes } from '../chrome/article-view-toolbar';
import {
    buildTitle as buildTitleNodes,
    buildMeta as buildMetaNodes,
    buildKeyLines as buildKeyLinesNodes,
} from '../content/article-view-content';
import { onReadingDepthChangeAction, onShowFullBodyAction } from './article-view-reading-depth';
import { type ReadingDepth } from '../../../services/content/reading-depth';
import {
    onStar as onStarAction,
    onDerank as onDerankAction,
    onToggleRead as onToggleReadAction,
    onToggleSaved as onToggleSavedAction,
    enqueueListen as enqueueListenAction,
    summarizeOpenArticle as summarizeOpenArticleAction,
    runCritique as runCritiqueAction,
} from '../chrome/article-view-actions';
import type { CritiqueMode } from '../content/critique/article-view-critique';
import {
    explainTerm as explainTermAction,
    saveTermHit as saveTermHitAction,
    onSelectionChange as onSelectionChangeAction,
} from './article-view-explain';
import { ArticleViewContentStage } from '../content/article-view-content-stage';

export abstract class ArticleViewReadingStage extends ArticleViewContentStage {
    onSavedArticlesChanged = () => {
        void (this as unknown as { refreshSavedState(): Promise<void> }).refreshSavedState();
    };

    onScroll = () => {
        handleProgressScroll(this);
    };

    onFindKey = (event: KeyboardEvent) => {
        this.find.handleKeyDown(event);
    };

    toggleFind = (): void => this.find.toggle();

    keyboardStar = (): void => void this.onStar();

    keyboardDerank = (): void => this.onDerank();

    keyboardOriginal(): void {
        const a = this.article;
        if (!a) return;
        noteOriginal(a.id, a.title);
        const link = safeHttpUrl(a.link);
        if (link) window.open(link, '_blank', 'noopener,noreferrer');
    }

    onExplainTerm = (term: string): void => void explainTermAction(this as never, term);

    onSaveTermHit = (hit: GlossaryHit): void => void saveTermHitAction(this as never, hit);

    onOpenTermSource = (articleId: string): void => this.openClusterMember(articleId);

    onSelectionChange = (): void => onSelectionChangeAction(this as never);

    onReadingDepthChange = (depth: ReadingDepth): void => onReadingDepthChangeAction(this as never, depth);

    onShowFullBody = (): void => onShowFullBodyAction(this as never);

    buildToolbar = (a: Article, link: string | undefined): Node[] => buildToolbarNodes(this as never, a, link);

    buildTitle = (a: Article, link: string | undefined): Node[] => buildTitleNodes(a, link);

    buildMeta = (a: Article): Node[] => buildMetaNodes(this as never, a);

    buildKeyLines = (): Node[] => buildKeyLinesNodes(this as never);

    private onStar = (): Promise<void> => onStarAction(this as never);

    private onDerank = (): void => onDerankAction(this as never);

    onToggleRead = (): Promise<void> => onToggleReadAction(this as never);

    onToggleSaved = (): Promise<void> => onToggleSavedAction(this as never);

    enqueueListen = (): void => enqueueListenAction(this as never);

    onSummarize = (): Promise<void> => summarizeOpenArticleAction(this as never);

    onCritique = (mode: CritiqueMode): Promise<void> => runCritiqueAction(this as never, mode);
}
