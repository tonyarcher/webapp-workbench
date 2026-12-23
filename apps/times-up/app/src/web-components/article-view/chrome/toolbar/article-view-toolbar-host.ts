import type { Article } from '../../../../packages/core/types';
import type { SnoozeWindow } from '../../../../services/reading/snooze';
import { type MenuAnchor } from '../../../menu-popover';
import type { ArticleFocus } from '../../reading/article-view-focus';

/**
 * State and handlers the toolbar builders read. The component passes itself
 * (`this as never`, matching the article-list render modules).
 */
export interface ArticleViewToolbarHost {
    deranked: boolean;
    savedForLater: boolean;
    overflowOpen: boolean;
    speedReadOpen: boolean;
    similarOpen: boolean;
    similarFeedsOpen: boolean;
    openSimilarFeeds(): void;
    openSimilar(): void;
    emitClose: () => void;
    onStar(): Promise<void>;
    onDerank(): void;
    onToggleRead(): Promise<void>;
    onToggleSaved(): Promise<void>;
    openBoardPicker(): Promise<void>;
    enqueueListen(): void;
    nativeShare(a: Article, link: string): Promise<void>;
    onManageFolders(anchor: MenuAnchor): void;
    toggleFind(): void;
    onReaderModeForFeed(): void;
    onSnooze(when: SnoozeWindow): void;
    focusMode: ArticleFocus;
    summaryOpen: boolean;
    summaryLoading: boolean;
    onSummarize(): Promise<void>;
    closeSummary(): void;
    paint(): void;
}
