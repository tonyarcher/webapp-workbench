import { sanitizeHtml, safeHttpUrl } from '../../services/feeds/parser';
import { articleVideo } from '../../services/content/video';
import {
    beginArticleProgress,
    flushProgressOnSwitch,
    handleProgressScroll,
    persistReadingProgress as persistArticleReadingProgress,
    restoreReadingProgress as restoreArticleReadingProgress,
} from './article-view-progress';
import { noteOriginal } from '../../packages/data/mutations';
import { isDeranked } from '../../services/interests/interesting-settings';
import { isSnapshotArticle } from '../../services/syncing/saved-queue';
import { areHighlightsEnabled } from '../../services/content/highlights';
import type { ArticleKeyword } from '../../services/discover/keywords';
import { applyArticleReaderMode, toggleArticleReaderMode } from './article-view-reader-mode';
import {
    buildNoteSection,
    refreshArticleNote as refreshArticleNoteAction,
    saveArticleNoteNow,
    useServerNote,
} from './article-view-notes';
import type { ArticleProvenance, EvidenceItem } from '../../services/api/articles/api-provenance';
import type { GlossaryHit } from '../../services/discover/glossary';
import { stripTags } from '../../packages/util/text';
import type { Article, AskResult, Board, RowHighlight } from '../../packages/core/types';
import { PERCENT, articleKeywords } from './article-view-signals';
import { nativeShare as nativeShareAction } from './article-view-share';
import { recordUsage } from '../../services/storage/usage';
import { snoozeArticle, snoozeUntil, type SnoozeWindow } from '../../services/reading/snooze';
import { renderBoardPicker, renderSpeedReadOverlay } from './article-view-overlays';
import { FeedFoldersMenu } from '../feed-folders-menu/feed-folders-menu';
import { SimilarView } from '../similar-view/similar-view';
import type { MenuAnchor } from '../menu-popover';
import '../speed-read-view/speed-read-view';
import { el, appendAll } from './article-view-dom';
import styles from './article-view.css?inline';

import { buildToolbar as buildToolbarNodes } from './article-view-toolbar';
import { ArticleFind } from './article-view-find';
import { ArticleFocus } from './article-view-focus';
import {
    buildTitle as buildTitleNodes,
    buildMeta as buildMetaNodes,
    buildKeyLines as buildKeyLinesNodes,
    buildContentNodes,
} from './article-view-content';
import { buildProvenance as buildProvenanceNodes } from './article-view-provenance';
import { buildCompanion as buildCompanionNodes } from './article-view-companion';
import { loadFeedFoldersAction, onReadingDepthChangeAction, onShowFullBodyAction } from './article-view-reading-depth';
import {
    loadReadingDepthSettings,
    readingDepthFor,
    type ReadingDepth,
    type ReadingDepthSettings,
} from '../../services/content/reading-depth';
import { buildTermsSection } from './article-view-terms';
import { ArticleClusterState, buildClusterLine } from './article-view-cluster';
import { clustersApi } from '../../services/api/discover/api-clusters';
import {
    onStar as onStarAction,
    onDerank as onDerankAction,
    onToggleRead as onToggleReadAction,
    onToggleSaved as onToggleSavedAction,
    refreshSavedState as refreshSavedStateAction,
    enqueueListen as enqueueListenAction,
    openBoardPicker as openBoardPickerAction,
    toggleBoardMembership as toggleBoardMembershipAction,
    createBoardFromPicker as createBoardFromPickerAction,
    emitClose as emitCloseAction,
    onToggleKeyLines as onToggleKeyLinesAction,
    refreshKeyLines as refreshKeyLinesAction,
    ensureRichContent as ensureRichContentAction,
    refreshProvenanceAction,
    toggleCompanionAction,
    toggleEvidencePicker as toggleEvidencePickerAction,
    pinEvidenceToBoard as pinEvidenceToBoardAction,
    resetArticleTransientState as resetArticleTransientStateAction,
    copyProvenance as copyProvenanceAction,
} from './article-view-actions';

import {
    explainTerm as explainTermAction,
    saveTermHit as saveTermHitAction,
    ensureExplainButton as ensureExplainButtonAction,
    onSelectionChange as onSelectionChangeAction,
} from './article-view-explain';
const OLDER_ARTICLE_THRESHOLD_MS = 31_536_000_000;

export class ArticleView extends HTMLElement {
    static styles = { cssText: styles };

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

    private focused = false;
    deranked = false;
    prevDeranked = false;
    prevStarred = false;
    savedForLater = false;
    overflowOpen = false;
    speedReadOpen = false;
    similarOpen = false;
    relatedCorpus: Article[] = [];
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
    companionOpen = false;
    companionLoading = false;
    companionResults: AskResult[] | null = null;
    companionError: string | null = null;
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
    private explainBtn: HTMLButtonElement | null = null;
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
    private readonly clusterState = new ArticleClusterState({
        articleId: () => this.article?.id ?? null,
        paint: () => this.paint(),
        openMember: (id) => this.openClusterMember(id),
    });
    bodyLoading = false;
    highlightsOn = areHighlightsEnabled();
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
    private root: ShadowRoot | null = null;
    private styleEl: HTMLStyleElement | null = null;
    private feedFoldersMenu: FeedFoldersMenu | null = null;
    private similarView: SimilarView | null = null;
    private readonly find = new ArticleFind(this, () => this.paint());
    readonly focusMode = new ArticleFocus(this);

    /** paint() is synchronous, so consumers can await a resolved promise. */
    get updateComplete(): Promise<void> {
        return Promise.resolve();
    }

    connectedCallback(): void {
        if (!this.root) {
            const shadow = this.attachShadow({ mode: 'open' });
            const style = document.createElement('style');
            style.textContent = ArticleView.styles.cssText;
            shadow.appendChild(style);
            this.root = shadow;
            this.styleEl = style;
        }
        // This element is only created while an article is open, so
        // connectedCallback is exactly "the dialog opened". The host is the
        // modal container, so the dialog semantics go on it rather than on a
        // wrapper, which would have meant restructuring the toolbar and body.
        this.setAttribute('role', 'dialog');
        this.setAttribute('aria-modal', 'true');
        this.setAttribute('tabindex', '-1');
        if (!this.feedFoldersMenu) {
            this.feedFoldersMenu = new FeedFoldersMenu();
            this.feedFoldersMenu.addEventListener('close', () => {
                if (this.feedFoldersMenu) this.feedFoldersMenu.open = false;
            });
        }
        window.addEventListener('share-settings-changed', this.onShareSettingsChanged);
        window.addEventListener('saved-articles-changed', this.onSavedArticlesChanged);
        this.addEventListener('scroll', this.onScroll);
        this.addEventListener('keydown', this.onFindKey);
        ensureExplainButtonAction(this as never);
        document.addEventListener('selectionchange', this.onSelectionChange);
        void loadFeedFoldersAction(this as never);
        this.paint();
    }

    disconnectedCallback(): void {
        persistArticleReadingProgress(this);
        window.removeEventListener('share-settings-changed', this.onShareSettingsChanged);
        window.removeEventListener('saved-articles-changed', this.onSavedArticlesChanged);
        this.removeEventListener('scroll', this.onScroll);
        this.removeEventListener('keydown', this.onFindKey);
        document.removeEventListener('selectionchange', this.onSelectionChange);
        this.find.close(false);
        this.focusMode.reset();
        if (this.progressSaveTimer !== null) window.clearTimeout(this.progressSaveTimer);
    }

    private onSavedArticlesChanged = () => {
        void this.refreshSavedState();
    };
    /** Progress bar: the host itself is the scroller. */
    private onScroll = () => {
        handleProgressScroll(this);
    };
    private onFindKey = (event: KeyboardEvent) => {
        this.find.handleKeyDown(event);
    };
    toggleFind = (): void => this.find.toggle();
    /** Keyboard entry points, called by the shell which owns global keys. */
    keyboardStar = (): void => void this.onStar();
    keyboardDerank = (): void => this.onDerank();
    keyboardOriginal(): void {
        const a = this.article;
        if (!a) return;
        noteOriginal(a.id, a.title);
        const link = safeHttpUrl(a.link);
        if (link) window.open(link, '_blank', 'noopener,noreferrer');
    }
    /** Re-paint when Settings changes which share buttons are shown. */
    private onShareSettingsChanged = () => {
        this.paint();
    };

    private openClusterMember(id: string): void {
        this.dispatchEvent(new CustomEvent('open-cluster-member', { detail: { id }, bubbles: true, composed: true }));
    }

    onSnooze = (when: SnoozeWindow): void => {
        const article = this.article;
        if (!article) return;
        snoozeArticle(article, snoozeUntil(when));
        window.dispatchEvent(new CustomEvent('snooze-changed'));
        this.emitClose();
    };

    onReaderModeForFeed = (): void => {
        toggleArticleReaderMode(this.article);
        this.paint();
    };

    /** Bookkeeping formerly in updated(), run when the article identity changes. */
    private onArticleChanged(): void {
        // A star/read toggle hands the element a new object built from the list
        // row, which has no body. Reapply the body already fetched for it.
        const incoming = this.article;
        if (incoming && !incoming.content && this.fetchedBody?.id === incoming.id) {
            this._article = { ...incoming, content: this.fetchedBody.html };
        }
        if (this.fetchedBody && this.fetchedBody.id !== this.article?.id) this.fetchedBody = null;
        this.sanitizedBody = null;
        this.deranked = this.article ? isDeranked(this.article.id) : false;
        this.keywords = this.article ? articleKeywords(this.article) : [];
        if (this.article?.id !== this.progressArticleId) {
            this.find.close(false);
            this.focusMode.reset();
            this.similarOpen = false;
            flushProgressOnSwitch(this);
            this.progressArticleId = this.article?.id ?? null;
            this.savedStateGen++;
            this.savedForLater = false;
            resetArticleTransientStateAction(this as never);
            const saved = beginArticleProgress(this);
            if (saved !== null && this.article) {
                void restoreArticleReadingProgress(this, this.article.id, saved);
            }
            const current = this.article;
            const snapshot = current !== null && isSnapshotArticle(current);
            const serverBacked = current !== null && !snapshot;
            if ((serverBacked || snapshot) && current && this.highlightsOn) {
                void this.refreshKeyLines();
            } else if (current && !current.content) {
                void this.ensureRichContent(current);
            }
            if (serverBacked) {
                void this.refreshProvenance();
                void this.refreshCluster();
                void this.refreshSavedState();
                void this.refreshArticleNote();
            }
        }
        applyArticleReaderMode(this.article);
    }

    private refreshArticleNote = (): Promise<void> => refreshArticleNoteAction(this as never);

    onArticleNoteInput = (value: string): void => {
        this.articleNoteBody = value;
    };

    onSaveArticleNote = (): void => {
        void saveArticleNoteNow(this as never, this.articleNoteUpdatedAt);
    };

    onUseServerNote = (): void => {
        useServerNote(this as never);
    };

    onKeepMineNote = (): void => {
        void saveArticleNoteNow(this as never, this.articleNoteConflictUpdatedAt);
    };

    private refreshProvenance = (): Promise<void> => refreshProvenanceAction(this as never);

    private async refreshCluster(): Promise<void> {
        const id = this.article?.id;
        if (!id) return;
        try {
            const result = await clustersApi.article(id);
            if (!this.isConnected || this.article?.id !== id) return;
            this.clusterState.reset(result, id);
            this.paint();
        } catch {
            // A missing cluster is normal; leave the line off.
        }
    }

    onManageFolders(anchor: MenuAnchor): void {
        const a = this.article;
        const id = a?.feedId;
        if (!a || !id || isSnapshotArticle(a) || !this.feedFoldersMenu) return;
        this.feedFoldersMenu.feedId = id;
        this.feedFoldersMenu.anchor = anchor;
        this.feedFoldersMenu.open = true;
    }

    onToggleEvidencePicker = (item: EvidenceItem): void => toggleEvidencePickerAction(this as never, item);

    onPinEvidence = (board: Board, item: EvidenceItem): void =>
        void pinEvidenceToBoardAction(this as never, board, item);

    onExplainTerm = (term: string): void => void explainTermAction(this as never, term);

    onSaveTermHit = (hit: GlossaryHit): void => void saveTermHitAction(this as never, hit);

    onOpenTermSource = (articleId: string): void => this.openClusterMember(articleId);

    private onSelectionChange = (): void => onSelectionChangeAction(this as never);

    onCopyProvenance = (): void => copyProvenanceAction(this as never);

    onToggleCompanion = (): void => toggleCompanionAction(this as never);

    onOpenCompanionResult = (result: AskResult): void => this.openClusterMember(result.articleId);
    onReadingDepthChange = (depth: ReadingDepth): void => onReadingDepthChangeAction(this as never, depth);
    onShowFullBody = (): void => onShowFullBodyAction(this as never);

    /** Rebuild the whole view from current state. */
    private paint(): void {
        const root = this.root;
        if (!root) return;
        const a = this.article;
        if (!a) {
            root.replaceChildren(
                ...(this.styleEl ? [this.styleEl] : []),
                ...(this.feedFoldersMenu ? [this.feedFoldersMenu] : []),
            );
            return;
        }
        let body = '';
        if (a.content) {
            if (this.sanitizedBody?.id !== a.id || this.sanitizedBody.source !== a.content) {
                this.sanitizedBody = { id: a.id, source: a.content, html: sanitizeHtml(a.content) };
            }
            body = this.sanitizedBody.html;
        }
        const link = safeHttpUrl(a.link);
        const video = articleVideo(a);

        const nodes: Node[] = [];
        const progress = el('div', 'read-progress');
        progress.setAttribute('aria-hidden', 'true');
        const progressSpan = el('span');
        progressSpan.style.width = `${Math.round(this.readProgress * PERCENT)}%`;
        progress.appendChild(progressSpan);
        nodes.push(progress);
        nodes.push(...this.buildToolbar(a, link));
        if (this.find.open) nodes.push(this.find.bar);

        const bodyDiv = el('div', 'body');
        appendAll(bodyDiv, this.buildTitle(a, link));
        appendAll(bodyDiv, this.buildMeta(a));
        appendAll(bodyDiv, buildTermsSection(this as never));
        appendAll(bodyDiv, buildClusterLine(this.clusterState));
        appendAll(bodyDiv, this.buildKeyLines());
        appendAll(bodyDiv, buildContentNodes(a, body, video, this.bodyLoading, this.readingDepth, this.onShowFullBody));
        appendAll(bodyDiv, buildProvenanceNodes(this));
        appendAll(bodyDiv, buildCompanionNodes(this));
        appendAll(bodyDiv, buildNoteSection(this as never, a));
        nodes.push(bodyDiv);

        nodes.push(
            ...renderBoardPicker(
                {
                    boardPickerOpen: this.boardPickerOpen,
                    boards: this.boards,
                    boardMembership: this.boardMembership,
                    newBoardTitle: this.newBoardTitle,
                    setNewBoardTitle: (value) => (this.newBoardTitle = value),
                    close: () => {
                        this.boardPickerOpen = false;
                        this.paint();
                    },
                    createBoard: () => void this.createBoardFromPicker(),
                    toggleMembership: (b, id) => void this.toggleBoardMembership(b, id),
                },
                a,
            ),
        );
        if (this.similarOpen) {
            const similar = this.relatedView();
            similar.setSeed(a, this.relatedCorpus);
            nodes.push(similar);
        }
        nodes.push(
            ...renderSpeedReadOverlay(this.speedReadOpen, stripTags(a.content ?? a.summary ?? ''), () => {
                this.speedReadOpen = false;
                this.paint();
            }),
        );

        const findFocused = this.find.focused;
        root.replaceChildren(
            ...(this.styleEl ? [this.styleEl] : []),
            ...nodes,
            ...(this.feedFoldersMenu ? [this.feedFoldersMenu] : []),
        );
        if (this.explainBtn) root.appendChild(this.explainBtn);
        this.find.refresh(root.querySelector('.content'));
        if (findFocused) this.find.focusInput(false);

        this.setAttribute('aria-label', a.title);
        if (this.focused) return;
        this.focused = true;
        this.focus();
    }

    /** Scroll-driven progress uses a targeted update so the DOM is not rebuilt. */
    private updateProgressBar(): void {
        const span = this.root?.querySelector('.read-progress span');
        if (span instanceof HTMLElement) {
            span.style.width = `${Math.round(this.readProgress * PERCENT)}%`;
        }
    }

    // ---- Thin delegators to the extracted renderer/action modules. ----

    private buildToolbar = (a: Article, link: string | undefined): Node[] => buildToolbarNodes(this as never, a, link);

    private buildTitle = (a: Article, link: string | undefined): Node[] => buildTitleNodes(a, link);

    private buildMeta = (a: Article): Node[] => buildMetaNodes(this as never, a);

    private buildKeyLines = (): Node[] => buildKeyLinesNodes(this as never);

    private onStar = (): Promise<void> => onStarAction(this as never);

    private onDerank = (): void => onDerankAction(this as never);

    onToggleRead = (): Promise<void> => onToggleReadAction(this as never);

    onToggleSaved = (): Promise<void> => onToggleSavedAction(this as never);

    private refreshSavedState = (): Promise<void> => refreshSavedStateAction(this as never);

    enqueueListen = (): void => enqueueListenAction(this as never);

    private relatedView(): SimilarView {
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

    openBoardPicker = (): Promise<void> => openBoardPickerAction(this as never);

    private toggleBoardMembership(board: Board, articleId: string): Promise<void> {
        return toggleBoardMembershipAction(this as never, board, articleId);
    }

    private createBoardFromPicker(): Promise<void> {
        return createBoardFromPickerAction(this as never);
    }

    nativeShare(a: Article, link: string): Promise<void> {
        return nativeShareAction(a, link);
    }

    emitClose = (): void => emitCloseAction(this as never);

    onToggleKeyLines(): void {
        onToggleKeyLinesAction(this as never);
    }

    private refreshKeyLines(): Promise<void> {
        return refreshKeyLinesAction(this as never);
    }

    ensureRichContent(a: Article): Promise<void> {
        return ensureRichContentAction(this as never, a);
    }
}

customElements.define('article-view', ArticleView);

declare global {
    interface HTMLElementTagNameMap {
        'article-view': ArticleView;
    }
}
