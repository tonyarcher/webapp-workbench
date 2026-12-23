import { areHighlightsEnabled } from '../../services/content/highlights';
import type { ArticleKeyword } from '../../services/discover/keywords';
import type { ArticleProvenance } from '../../services/api/articles/api-provenance';
import type { SourceInfoResult } from '../../services/api';
import type { GlossaryHit } from '../../services/discover/glossary';
import type { Article, ArticleHighlight, AskResult, Board, RowHighlight } from '../../packages/core/types';
import type { HighlightAnchor } from '../../services/highlights/highlight-anchor';
import { recordUsage } from '../../services/storage/usage';
import { FeedFoldersMenu } from '../feed-folders-menu/feed-folders-menu';
import { SimilarView } from '../similar-view/similar-view';
import { ArticleFind } from './reading/article-view-find';
import { ArticleFocus } from './reading/article-view-focus';
import {
    loadReadingDepthSettings,
    readingDepthFor,
    type ReadingDepth,
    type ReadingDepthSettings,
} from '../../services/content/reading-depth';
import type { CritiqueMode } from './content/critique/article-view-critique';
import { ArticleClusterState } from './content/article-view-cluster';
import { ArticleDuplicatesState } from './content/article-view-duplicates';

const OLDER_ARTICLE_THRESHOLD_MS = 31_536_000_000;

export abstract class ArticleViewBase extends HTMLElement {
    private _article: Article | null = null;
    get article(): Article | null {
        return this._article;
    }
    set article(value: Article | null) {
        if (this._article === value) return;
        this._article = value;
        if (value?.published) {
            const ageMs = Date.now() - new Date(value.published).getTime();
            if (ageMs > OLDER_ARTICLE_THRESHOLD_MS) recordUsage('older_article_opened');
        }
        this.onArticleChanged();
        this.paint();
    }

    protected focused = false;
    deranked = false;
    prevDeranked = false;
    prevStarred = false;
    savedForLater = false;
    overflowOpen = false;
    speedReadOpen = false;
    similarOpen = false;
    similarFeedsOpen = false;
    protected similarFeedsViewEl: HTMLElement | null = null;
    relatedLibrary: Article[] = [];
    boardPickerOpen = false;
    boards: Board[] = [];
    boardMembership = new Set<string>();
    newBoardTitle = '';
    keywords: ArticleKeyword[] = [];
    /** Stored body fetched for a list row; survives parent object churn. */
    fetchedBody: { id: string; html: string } | null = null;
    /** Prevent async saved-state refresh from clobbering newer intent/results. */
    savedStateGen = 0;
    /** Decision-model-selected key lines for the open article. */
    keyLines: RowHighlight | null = null;
    keyLinesLoading = false;
    /** Extractive evidence for the open article; loaded on article change. */
    provenance: ArticleProvenance | null = null;
    provenanceLoading = false;
    /** Connector bookkeeping for the open article's feed (source-info). */
    sourceInfo: SourceInfoResult | null = null;
    companionOpen = false;
    companionLoading = false;
    companionResults: AskResult[] | null = null;
    companionError: string | null = null;
    critiqueOpen = false;
    critiqueRequest = 0;
    critiqueLoading = false;
    critiqueMode: CritiqueMode | null = null;
    critiqueText: string | null = null;
    critiqueError: string | null = null;
    summaryOpen = false;
    summaryRequest = 0;
    summaryLoading = false;
    summaryText: string | null = null;
    summaryError: string | null = null;
    readingDepthSession: ReadingDepth | null = null;
    readingDepthSettings: ReadingDepthSettings = loadReadingDepthSettings();
    feedFolderById: Map<string, string | null> = new Map();

    get readingDepth(): ReadingDepth {
        if (this.readingDepthSession) return this.readingDepthSession;
        const folderId = this.article ? (this.feedFolderById.get(this.article.feedId) ?? null) : null;
        return readingDepthFor(this.readingDepthSettings, folderId);
    }
    explainedTerm: string | null = null;
    termHits: GlossaryHit[] = [];
    termLoading = false;
    protected explainBtn: HTMLButtonElement | null = null;
    evidencePickerFor: string | null = null;
    evidenceBoards: Board[] = [];
    /** Synced per-article user note for the open article (H4). */
    articleNoteBody = '';
    articleNoteSavedBody = '';
    articleNoteStatus = '';
    articleNoteUpdatedAt = 0;
    articleNoteConflict: string | null = null;
    articleNoteConflictUpdatedAt = 0;
    /** Learned topic group; never read from article text at request time. */
    /** Same-story alternates; never read from article text at request time. */
    protected readonly duplicatesState = new ArticleDuplicatesState({
        articleId: () => this.article?.id ?? null,
        paint: () => this.paint(),
        openMember: (id) => this.openClusterMember(id),
    });
    protected readonly clusterState = new ArticleClusterState({
        articleId: () => this.article?.id ?? null,
        paint: () => this.paint(),
        openMember: (id) => this.openClusterMember(id),
    });
    bodyLoading = false;
    highlightsOn = areHighlightsEnabled();
    /** C5 reader highlights for the open article, re-anchored on paint. */
    articleHighlights: ArticleHighlight[] = [];
    activeHighlightId: string | null = null;
    pendingAnchor: HighlightAnchor | null = null;
    highlightDraft = '';
    highlightBarOpen = false;
    /** Article the progress bar belongs to; object identity churns on star. */
    progressArticleId: string | null = null;
    private _readProgress = 0;
    /** 0..1 fraction of the article scrolled, for the progress bar. */
    get readProgress(): number {
        return this._readProgress;
    }
    set readProgress(value: number) {
        this._readProgress = value;
        this.updateProgressBar();
    }
    /** Prevent saving "0" before a saved position is restored for the open article. */
    progressRestorePending = false;
    progressSaveTimer: number | null = null;
    progressRestoreUserScrolled = false;
    progressApplyingRestore = false;

    /** Sanitized body keyed by article; rebuilt on paint. */
    sanitizedBody: { id: string; source: string | undefined; html: string } | null = null;
    protected root: ShadowRoot | null = null;
    protected styleEl: HTMLStyleElement | null = null;
    protected feedFoldersMenu: FeedFoldersMenu | null = null;
    protected similarView: SimilarView | null = null;
    protected readonly find = new ArticleFind(this, () => this.paint());
    readonly focusMode = new ArticleFocus(this);

    /** paint() is synchronous, so consumers can await a resolved promise. */
    get updateComplete(): Promise<void> {
        return Promise.resolve();
    }

    closeCritique(): void {
        // Dismissing invalidates the in-flight request, as with the summary.
        this.critiqueRequest += 1;
        this.critiqueOpen = false;
        this.critiqueLoading = false;
        this.paint();
    }

    closeSummary(): void {
        // Invalidate the in-flight request so its result cannot repaint the
        // panel after the user dismissed it.
        this.summaryRequest += 1;
        this.summaryOpen = false;
        this.summaryLoading = false;
        this.paint();
    }

    protected abstract paint(): void;

    protected abstract onArticleChanged(): void;

    protected abstract updateProgressBar(): void;

    protected abstract openClusterMember(id: string): void;
}
