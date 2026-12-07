import {
    addToBoard,
    createBoard as createBoardMutation,
    markArticleRead,
    markArticleUnread,
    noteDerank,
    removeFromBoard,
    pinBoardEvidence,
    saveForLater,
    toggleStar,
    unsaveForLater,
} from '../../../packages/data/mutations';
import { isSnapshotArticle } from '../../../services/syncing/saved-queue';
import { fetchSavedArticlesList } from '../../../packages/data/query';
import { stripTags } from '../../../packages/util/text';
import type { ArticleKeyword } from '../../../services/discover/keywords';
import type { Article, AskResult, Board, RowHighlight } from '../../../packages/core/types';
import { recordUsage } from '../../../services/storage/usage';
import { enqueue } from '../../../services/content/listen-queue';
import { toastError, toastInfo } from '../../../services/platform/toast';
import { navigate } from '../../../packages/core/router';
import { loadRowHighlights, setHighlightsEnabled } from '../../../services/content/highlights';
import { type ArticleProvenance, type EvidenceItem } from '../../../services/api/articles/api-provenance';
import { articleKeywords } from '../signals/article-view-signals';
import type { GlossaryHit } from '../../../services/discover/glossary';
import { copyText } from './article-view-copy';
import { provenanceToMarkdown } from '../../../services/export/provenance-export';
import { companionSeedQuestion } from '../signals/article-view-companion';
import { resetArticleNoteState } from '../content/article-view-notes';
import type { ReadingDepth, ReadingDepthSettings } from '../../../services/content/reading-depth';
import { resetTermState } from '../reading/article-view-explain';
import { persistReadingProgress } from '../reading/article-view-progress';
import type { ArticleClusterState } from '../content/article-view-cluster';
import { askApi } from '../../../services/api';
import { provenanceApi } from '../../../services/api/articles/api-provenance';
import { boardsApi } from '../../../services/api';

const MAX_EXTRACT_TEXT_CHARS = 1200;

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
    provenance: ArticleProvenance | null;
    provenanceLoading: boolean;
    companionOpen: boolean;
    companionLoading: boolean;
    companionResults: AskResult[] | null;
    companionError: string | null;
    readingDepth: ReadingDepth;
    readingDepthSession: ReadingDepth | null;
    readingDepthSettings: ReadingDepthSettings;
    feedFolderById: Map<string, string | null>;
    clusterState: ArticleClusterState;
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

export async function onStar(host: ArticleViewActionsHost): Promise<void> {
    const started = host.article;
    if (!started || isSnapshotArticle(started)) return;
    const next = !started.starred;
    if (next) {
        host.prevDeranked = host.deranked;
        noteDerank(started.id, started.title, false);
        host.deranked = false;
    } else if (host.prevDeranked) {
        noteDerank(started.id, started.title, true);
        host.deranked = true;
        host.prevDeranked = false;
    }
    host.article = { ...started, starred: next };
    if (await toggleStar(started.id, next)) {
        window.dispatchEvent(new CustomEvent('article-starred', { detail: { id: started.id, starred: next } }));
    } else if (host.article?.id === started.id) {
        host.article = { ...host.article, starred: started.starred };
        window.dispatchEvent(
            new CustomEvent('article-starred', { detail: { id: started.id, starred: started.starred } }),
        );
    }
}

export async function onToggleRead(host: ArticleViewActionsHost): Promise<void> {
    const started = host.article;
    if (!started || isSnapshotArticle(started)) return;
    const nextRead: 0 | 1 = started.read ? 0 : 1;
    host.article = { ...started, read: nextRead };
    const ok = nextRead === 1 ? await markArticleRead(started.id) : await markArticleUnread(started.id);
    if (!ok) {
        if (host.article?.id === started.id) host.article = { ...host.article, read: started.read };
        window.dispatchEvent(new CustomEvent('article-read', { detail: { id: started.id, read: started.read } }));
        return;
    }
    window.dispatchEvent(new CustomEvent('article-read', { detail: { id: started.id, read: nextRead } }));
}

export async function refreshSavedState(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a) {
        host.savedForLater = false;
        host.paint();
        return;
    }
    const gen = ++host.savedStateGen;
    try {
        const items = await fetchSavedArticlesList();
        if (host.article?.id !== a.id || host.savedStateGen !== gen) return;
        host.savedForLater = items.some((s) => s.articleId === a.id);
        host.paint();
    } catch {
        // keep previous state on transient failures
    }
}

export function enqueueListen(host: ArticleViewActionsHost): void {
    const a = host.article;
    if (!a) return;
    const text = stripTags(a.content ?? a.summary ?? '');
    try {
        enqueue({ id: a.id, title: a.title, text });
        window.dispatchEvent(new CustomEvent('listen-queue-changed'));
        toastInfo('Added to listen queue');
        navigate({ kind: 'listen' });
    } catch {
        toastError('Could not add to listen queue (storage full).');
    }
}

export async function openBoardPicker(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a || isSnapshotArticle(a)) return;
    host.boardPickerOpen = true;
    host.newBoardTitle = '';
    host.paint();
    try {
        const boards = await boardsApi.list();
        host.boards = boards;
        const membership = new Set<string>();
        await Promise.all(
            boards.map(async (b) => {
                try {
                    const entries = await boardsApi.entries(b.id);
                    if (entries.some((e) => e.articleId === a.id)) membership.add(b.id);
                } catch {
                    /* ignore */
                }
            }),
        );
        host.boardMembership = membership;
        host.paint();
    } catch {
        host.boards = [];
        host.paint();
    }
}

export async function toggleBoardMembership(
    host: ArticleViewActionsHost,
    board: Board,
    articleId: string,
): Promise<void> {
    if (host.boardMembership.has(board.id)) {
        if (await removeFromBoard(board.id, articleId)) {
            const next = new Set(host.boardMembership);
            next.delete(board.id);
            host.boardMembership = next;
            host.paint();
        }
    } else {
        if (await addToBoard(board.id, articleId)) {
            const next = new Set(host.boardMembership);
            next.add(board.id);
            host.boardMembership = next;
            host.paint();
        }
    }
}

export async function createBoardFromPicker(host: ArticleViewActionsHost): Promise<void> {
    const title = host.newBoardTitle.trim();
    if (!title || !host.article) return;
    const board = await createBoardMutation(title);
    if (!board) return;
    host.newBoardTitle = '';
    host.boards = [...host.boards, board];
    await addToBoard(board.id, host.article.id);
    const next = new Set(host.boardMembership);
    next.add(board.id);
    host.boardMembership = next;
    host.paint();
}

export async function onToggleSaved(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a || isSnapshotArticle(a)) return;
    const next = !host.savedForLater;
    // Invalidate any in-flight refresh so it cannot overwrite optimistic intent.
    host.savedStateGen++;
    host.savedForLater = next;
    host.paint();
    const ok = next ? await saveForLater(a.id) : await unsaveForLater(a.id);
    if (!ok) {
        if (host.article?.id === a.id) {
            host.savedForLater = !next;
            host.paint();
        }
        void host.refreshSavedState();
        return;
    }
    void host.refreshSavedState();
}

export function onDerank(host: ArticleViewActionsHost): void {
    const a = host.article;
    if (!a || isSnapshotArticle(a)) return;
    const next = !host.deranked;
    if (next) {
        host.prevStarred = a.starred;
        noteDerank(a.id, a.title, true);
        host.deranked = true;
        if (a.starred) {
            host.article = { ...a, starred: false };
            void toggleStar(a.id, false);
        }
    } else {
        noteDerank(a.id, a.title, false);
        host.deranked = false;
        if (host.prevStarred) {
            host.article = { ...a, starred: true };
            void toggleStar(a.id, true);
            host.prevStarred = false;
        }
    }
    host.paint();
}

export function emitClose(host: ArticleViewActionsHost): void {
    persistReadingProgress(host as never);
    host.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
}

/**
 * Fetch the decision model's selected excerpts. They are verbatim slices of
 * this article, so the panel cites the open row and never adds prose.
 * When stored content is thin, try dynamic full-text extraction first.
 */
export async function refreshKeyLines(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a || !host.highlightsOn) return;
    host.keyLinesLoading = true;
    host.paint();
    await host.ensureRichContent(a);
    const current = host.article;
    if (!current || current.id !== a.id || !host.highlightsOn) {
        host.keyLinesLoading = false;
        host.paint();
        return;
    }
    const result = await loadRowHighlights(current.id);
    if (host.article?.id !== a.id) return;
    host.keyLines = result;
    host.keyLinesLoading = false;
    host.paint();
}

/** Load the stored body for list rows that omitted content, then extract if thin. */
export async function ensureRichContent(host: ArticleViewActionsHost, a: Article): Promise<void> {
    const open = (): Article | null => (host.article?.id === a.id ? host.article : null);
    host.bodyLoading = true;
    host.paint();
    try {
        const snapshot = a.snapshotSource;
        if (snapshot) {
            const { boardsApi, savedApi } = await import('../../../services/api');
            const html =
                snapshot.kind === 'saved'
                    ? await savedApi.content(snapshot.articleId)
                    : await boardsApi.entryContent(snapshot.boardId, snapshot.articleId);
            const still = open();
            if (!still || !html) return;
            const next = { ...still, content: html };
            recordUsage('body_loaded');
            host.fetchedBody = { id: next.id, html };
            host.article = next;
            host.sanitizedBody = null;
            host.keywords = articleKeywords(next);
            host.paint();
            return;
        }
        const { aiApi, articlesApi } = await import('../../../services/api');
        if (!a.content) {
            const body = await articlesApi.body(a.id);
            if (!body) {
                // No stored body: fall through to on-demand extraction below.
            } else {
                const still = open();
                if (!still) return;
                const next = { ...still, content: body };
                recordUsage('body_loaded');
                host.fetchedBody = { id: next.id, html: body };
                host.article = next;
                host.sanitizedBody = null;
                host.keywords = articleKeywords(next);
                host.paint();
                return;
            }
        }
        const current = open();
        if (!current) return;
        const text = stripTags(current.content ?? current.summary ?? '');
        if (text.length >= MAX_EXTRACT_TEXT_CHARS || !current.link) return;
        const res = await aiApi.extract(current.id);
        if (!res.extracted || !open()) return;
        // The extract response intentionally omits the body. Read the stored
        // text through the narrow gzip route so the full article replaces the
        // short RSS description.
        const body = await articlesApi.body(current.id);
        const still = open();
        if (!still || !body) return;
        const next = {
            ...still,
            content: body,
            summary: res.article.summary ?? still.summary,
        };
        recordUsage('body_loaded');
        // Keep local read/starred and other user state; extraction only enriches content.
        host.article = next;
        host.sanitizedBody = null;
        host.keywords = articleKeywords(next);
        host.paint();
    } catch {
        // body/extraction is best-effort; keep showing stored content
    } finally {
        // After every await, recheck the owner: a switched article must not
        // inherit this load's state or paint over the newer selection.
        if (host.article?.id === a.id) {
            host.bodyLoading = false;
            host.paint();
        }
    }
}

export function onToggleKeyLines(host: ArticleViewActionsHost): void {
    host.highlightsOn = !host.highlightsOn;
    setHighlightsEnabled(host.highlightsOn);
    if (!host.highlightsOn) {
        host.keyLines = null;
        host.keyLinesLoading = false;
        host.paint();
        return;
    }
    host.paint();
    void host.refreshKeyLines();
}

export async function refreshProvenanceAction(host: ArticleViewActionsHost): Promise<void> {
    const id = host.article?.id;
    if (!id) return;
    host.provenanceLoading = true;
    host.paint();
    try {
        const result = await provenanceApi.article(id);
        if (!host.isConnected || host.article?.id !== id) return;
        host.provenance = result;
    } catch {
        if (!host.isConnected || host.article?.id !== id) return;
        host.provenance = null;
    } finally {
        if (host.article?.id === id && host.readingDepth === 'deep') {
            host.companionOpen = true;
            void refreshCompanionAction(host);
        }
        if (host.isConnected && host.article?.id === id) {
            host.provenanceLoading = false;
            host.paint();
        }
    }
}

/** Open the board picker under one evidence item and load the board list. */
export function toggleEvidencePicker(host: ArticleViewActionsHost, item: EvidenceItem): void {
    if (host.evidencePickerFor === item.id) {
        host.evidencePickerFor = null;
        host.paint();
        return;
    }
    host.evidencePickerFor = item.id;
    host.evidenceBoards = [];
    host.paint();
    void boardsApi
        .list()
        .then((boards) => {
            if (host.evidencePickerFor !== item.id) return;
            host.evidenceBoards = boards;
            host.paint();
        })
        .catch(() => {
            if (host.evidencePickerFor !== item.id) return;
            host.evidenceBoards = [];
            host.paint();
        });
}

export async function pinEvidenceToBoard(
    host: ArticleViewActionsHost,
    board: Board,
    item: EvidenceItem,
): Promise<void> {
    const ok = await pinBoardEvidence(board.id, item.articleId, item.id);
    if (!ok) return;
    host.evidencePickerFor = null;
    host.evidenceBoards = [];
    toastInfo(`Pinned to ${board.title}`);
    host.paint();
}

/** Transient per-article state reset when the open article changes. */
export function resetArticleTransientState(host: ArticleViewActionsHost): void {
    host.keyLines = null;
    host.keyLinesLoading = false;
    host.provenance = null;
    host.companionOpen = false;
    host.companionLoading = false;
    host.companionResults = null;
    host.companionError = null;
    host.readingDepthSession = null;
    resetTermState(host as never);
    host.provenanceLoading = false;
    host.evidencePickerFor = null;
    host.evidenceBoards = [];
    resetArticleNoteState(host as never);
    host.clusterState.reset(null, null);
    host.bodyLoading = false;
    host.prevDeranked = false;
    host.prevStarred = false;
}

export function copyProvenance(host: ArticleViewActionsHost): void {
    const data = host.provenance;
    if (!data) return;
    void copyText(provenanceToMarkdown(data)).then((copied) => {
        if (copied) toastInfo('Evidence copied as markdown');
        else toastError('Could not copy evidence');
    });
}

/** Toggle the reading companion; first open loads related coverage. */
export function toggleCompanionAction(host: ArticleViewActionsHost): void {
    host.companionOpen = !host.companionOpen;
    host.paint();
    if (host.companionOpen && host.companionResults === null && !host.companionLoading) {
        void refreshCompanionAction(host);
    }
}

/** Related rows for the open article via the ask pipeline; the open row itself is excluded. */
export async function refreshCompanionAction(host: ArticleViewActionsHost): Promise<void> {
    const article = host.article;
    if (!article) return;
    const id = article.id;
    const keywordWords = (host.keywords?.length ? host.keywords : articleKeywords(article)).map((k) => k.word);
    const question = companionSeedQuestion(article.title, keywordWords);
    if (!question) {
        host.companionError = 'This article has no title to search with.';
        host.paint();
        return;
    }
    host.companionLoading = true;
    host.companionError = null;
    host.paint();
    try {
        const results = await askApi.ask({ question, limit: 8 });
        if (!host.isConnected || host.article?.id !== id) return;
        host.companionResults = results.filter((result) => result.articleId !== id);
    } catch {
        if (!host.isConnected || host.article?.id !== id) return;
        host.companionError = 'Related coverage failed to load.';
    } finally {
        if (host.isConnected && host.article?.id === id) {
            host.companionLoading = false;
            host.paint();
        }
    }
}
