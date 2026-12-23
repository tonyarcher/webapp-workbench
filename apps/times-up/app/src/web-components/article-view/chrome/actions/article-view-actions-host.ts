import type { ArticleKeyword } from '../../../../services/discover/keywords';
import type { CritiqueMode } from '../../content/critique/article-view-critique';
import type { Article, ArticleHighlight, AskResult, Board, RowHighlight } from '../../../../packages/core/types';
import type { HighlightAnchor } from '../../../../services/highlights/highlight-anchor';
import { type ArticleProvenance } from '../../../../services/api/articles/api-provenance';
import type { SourceInfoResult } from '../../../../services/api';
import type { GlossaryHit } from '../../../../services/discover/glossary';
import type { ReadingDepth, ReadingDepthSettings } from '../../../../services/content/reading-depth';
import type { ArticleClusterState } from '../../content/article-view-cluster';
import type { ArticleDuplicatesState } from '../../content/article-view-duplicates';

/**
 * State and methods the action helpers read and update on the component. The
 * component passes itself (`this as never`, matching the article-list modules).
 */
export interface ArticleViewActionsHost {
    article: Article | null;
    deranked: boolean;
    prevDeranked: boolean;
    prevStarred: boolean;
    savedForLater: boolean;
    savedStateGen: number;
    boardPickerOpen: boolean;
    boards: Board[];
    boardMembership: Set<string>;
    newBoardTitle: string;
    keyLines: RowHighlight | null;
    keyLinesLoading: boolean;
    /** True while a stored body or extraction is in flight for the open article. */
    bodyLoading: boolean;
    highlightsOn: boolean;
    articleHighlights: ArticleHighlight[];
    similarFeedsOpen: boolean;
    activeHighlightId: string | null;
    pendingAnchor: HighlightAnchor | null;
    highlightDraft: string;
    highlightBarOpen: boolean;
    provenance: ArticleProvenance | null;
    provenanceLoading: boolean;
    sourceInfo: SourceInfoResult | null;
    companionOpen: boolean;
    companionLoading: boolean;
    companionResults: AskResult[] | null;
    companionError: string | null;
    critiqueOpen: boolean;
    critiqueRequest: number;
    critiqueLoading: boolean;
    critiqueMode: CritiqueMode | null;
    critiqueText: string | null;
    critiqueError: string | null;
    summaryOpen: boolean;
    summaryRequest: number;
    summaryLoading: boolean;
    summaryText: string | null;
    summaryError: string | null;
    readingDepth: ReadingDepth;
    readingDepthSession: ReadingDepth | null;
    readingDepthSettings: ReadingDepthSettings;
    feedFolderById: Map<string, string | null>;
    clusterState: ArticleClusterState;
    duplicatesState: ArticleDuplicatesState;
    evidencePickerFor: string | null;
    evidenceBoards: Board[];
    explainedTerm: string | null;
    termHits: GlossaryHit[];
    termLoading: boolean;
    selectionTerm: string;
    explainBtn: HTMLButtonElement | null;
    shadowRoot: ShadowRoot | null;
    isConnected: boolean;
    sanitizedBody: { id: string; source: string | undefined; html: string } | null;
    keywords: ArticleKeyword[];
    /** Stored body fetched for a list row; survives parent object churn. */
    fetchedBody: { id: string; html: string } | null;
    dispatchEvent(e: Event): boolean;
    paint(): void;
    refreshSavedState(): Promise<void>;
    refreshKeyLines(): Promise<void>;
    ensureRichContent(a: Article): Promise<void>;
}
