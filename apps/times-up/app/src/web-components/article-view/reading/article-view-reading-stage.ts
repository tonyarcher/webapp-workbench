import type { Article } from '../../../packages/core/types';
import { noteOriginal } from '../../../packages/data/mutations';
import type { GlossaryHit } from '../../../services/discover/glossary';
import { safeHttpUrl } from '../../../services/feeds/parser';
import {
    enqueueListen as enqueueListenAction,
    onDerank as onDerankAction,
    onStar as onStarAction,
    onToggleRead as onToggleReadAction,
    onToggleSaved as onToggleSavedAction,
    runCritique as runCritiqueAction,
    summarizeOpenArticle as summarizeOpenArticleAction,
} from '../chrome/article-view-actions';
import { buildToolbar as buildToolbarNodes } from '../chrome/article-view-toolbar';
import {
    buildKeyLines as buildKeyLinesNodes,
    buildMeta as buildMetaNodes,
    buildTitle as buildTitleNodes,
} from '../content/article-view-content';
import { ArticleViewContentStage } from '../content/article-view-content-stage';
import type { CritiqueMode } from '../content/critique/article-view-critique';
import {
    explainTerm as explainTermAction,
    onSelectionChange as onSelectionChangeAction,
    saveTermHit as saveTermHitAction,
} from './article-view-explain';
import { handleProgressScroll } from './article-view-progress';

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

    openFind = (): void => {
        if (this.find.open) this.find.focusInput();
        else this.find.toggle();
    };

    /** Closes an open find bar; false when nothing was open. */
    closeFind = (): boolean => {
        if (!this.find.open) return false;
        this.find.close();
        return true;
    };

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
