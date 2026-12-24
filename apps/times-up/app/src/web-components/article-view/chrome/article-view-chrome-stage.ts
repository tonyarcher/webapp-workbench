import type { Board } from '../../../packages/core/types';
import { stripTags } from '../../../packages/util/text';
import { articleVideo } from '../../../services/content/video';
import { safeHttpUrl, sanitizeHtml } from '../../../services/feeds/parser';
import { isSnapshotArticle } from '../../../services/syncing/saved-queue';
import { FeedFoldersMenu } from '../../feed-folders-menu/feed-folders-menu';
import { buildClusterLine } from '../content/article-view-cluster';
import { buildContentNodes } from '../content/article-view-content';
import { buildDuplicatesLine } from '../content/article-view-duplicates';
import {
    buildHighlightBar,
    handleHighlightClick,
    handleHighlightSelection,
    wrapArticleHighlights,
} from '../content/article-view-highlights';
import { buildNoteSection } from '../content/article-view-notes';
import { buildProvenance as buildProvenanceNodes } from '../content/article-view-provenance';
import { buildTermsSection } from '../content/article-view-terms';
import { renderCritiqueSection } from '../content/critique/article-view-critique';
import { ensureExplainButton as ensureExplainButtonAction } from '../reading/article-view-explain';
import { persistReadingProgress as persistArticleReadingProgress } from '../reading/article-view-progress';
import { buildCompanion as buildCompanionNodes } from '../signals/article-view-companion';
import { PERCENT } from '../signals/article-view-signals';
import { ArticleViewSignalsStage } from '../signals/article-view-signals-stage';
import {
    createBoardFromPicker as createBoardFromPickerAction,
    openBoardPicker as openBoardPickerAction,
    toggleBoardMembership as toggleBoardMembershipAction,
} from './article-view-actions';
import { appendAll, el } from './article-view-dom';
import { ensureKeywordPillStyles } from '../../keyword-pill/keyword-pill';
import { renderBoardPicker, renderSpeedReadOverlay, renderSummaryPanel } from './article-view-overlays';

export class ArticleViewChromeStage extends ArticleViewSignalsStage {
    connectedCallback(): void {
        if (!this.root) {
            const shadow = this.attachShadow({ mode: 'open' });
            const style = document.createElement('style');
            style.textContent = (this.constructor as unknown as { styles: { cssText: string } }).styles.cssText;
            shadow.appendChild(style);
            this.root = shadow;
            this.styleEl = style;
            ensureKeywordPillStyles(shadow);
            this.pillStyleEl = shadow.querySelector('style[data-keyword-pill-styles]');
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
        this.addEventListener('mouseup', this.onHighlightSelection);
        this.addEventListener('click', this.onHighlightMarkClick);
        this.paint();
    }

    disconnectedCallback(): void {
        persistArticleReadingProgress(this);
        window.removeEventListener('share-settings-changed', this.onShareSettingsChanged);
        window.removeEventListener('saved-articles-changed', this.onSavedArticlesChanged);
        this.removeEventListener('scroll', this.onScroll);
        this.removeEventListener('keydown', this.onFindKey);
        document.removeEventListener('selectionchange', this.onSelectionChange);
        this.removeEventListener('mouseup', this.onHighlightSelection);
        this.removeEventListener('click', this.onHighlightMarkClick);
        this.find.close(false);
        this.focusMode.reset();
        if (this.progressSaveTimer !== null) window.clearTimeout(this.progressSaveTimer);
    }

    protected paint(): void {
        const root = this.root;
        if (!root) return;
        const a = this.article;
        if (!a) {
            root.replaceChildren(
                ...(this.styleEl ? [this.styleEl] : []),
                ...(this.pillStyleEl ? [this.pillStyleEl] : []),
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
        nodes.push(...renderSummaryPanel(this));
        if (this.find.open) nodes.push(this.find.bar);

        const bodyDiv = el('div', 'body');
        appendAll(bodyDiv, this.buildTitle(a, link));
        appendAll(bodyDiv, this.buildMeta(a));
        appendAll(bodyDiv, buildTermsSection(this as never));
        appendAll(bodyDiv, buildClusterLine(this.clusterState));
        appendAll(bodyDiv, this.buildKeyLines());
        appendAll(bodyDiv, buildContentNodes(a, body, video, this.bodyLoading));
        appendAll(bodyDiv, buildHighlightBar(this as never));
        const contentEl = bodyDiv.querySelector<HTMLElement>('.content');
        if (contentEl) wrapArticleHighlights(contentEl, this.articleHighlights);
        appendAll(bodyDiv, buildProvenanceNodes(this));
        appendAll(bodyDiv, buildCompanionNodes(this));
        appendAll(bodyDiv, buildNoteSection(this as never, a));
        appendAll(bodyDiv, buildDuplicatesLine(this.duplicatesState));
        appendAll(bodyDiv, renderCritiqueSection(this));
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
        if (this.similarFeedsOpen && !isSnapshotArticle(a)) {
            const similarFeeds = this.similarFeeds();
            similarFeeds.setFeed(a.feedId);
            nodes.push(similarFeeds);
        }
        if (this.similarOpen) {
            const similar = this.relatedView();
            similar.setSeed(a, this.relatedLibrary);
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
            ...(this.pillStyleEl ? [this.pillStyleEl] : []),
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

    protected updateProgressBar(): void {
        const span = this.root?.querySelector('.read-progress span');
        if (span instanceof HTMLElement) {
            span.style.width = `${Math.round(this.readProgress * PERCENT)}%`;
        }
    }

    private onHighlightSelection = (): void => {
        handleHighlightSelection(this as never);
    };

    private onHighlightMarkClick = (event: Event): void => {
        handleHighlightClick(this as never, event);
    };

    openSimilarFeeds(): void {
        this.similarFeedsOpen = true;
    }

    private similarFeeds(): HTMLElement & { setFeed(feedId: string): void } {
        if (!this.similarFeedsViewEl) {
            const view = document.createElement('similar-feeds-view') as HTMLElement & {
                setFeed(feedId: string): void;
            };
            view.addEventListener('close', () => {
                this.similarFeedsOpen = false;
                this.paint();
            });
            this.similarFeedsViewEl = view;
        }
        return this.similarFeedsViewEl as HTMLElement & { setFeed(feedId: string): void };
    }
    openBoardPicker = (): Promise<void> => openBoardPickerAction(this as never);

    private toggleBoardMembership(board: Board, articleId: string): Promise<void> {
        return toggleBoardMembershipAction(this as never, board, articleId);
    }

    private createBoardFromPicker(): Promise<void> {
        return createBoardFromPickerAction(this as never);
    }
}
