import { refreshArticleNote as refreshArticleNoteAction } from './article-view-notes';
import { loadArticleHighlights as loadArticleHighlightsAction } from './article-view-highlights';
import {
    refreshKeyLines as refreshKeyLinesAction,
    refreshProvenanceAction,
    resetArticleTransientState as resetArticleTransientStateAction,
} from '../chrome/article-view-actions';
import {
    beginArticleProgress,
    flushProgressOnSwitch,
    restoreReadingProgress as restoreArticleReadingProgress,
} from '../reading/article-view-progress';
import { applyArticleReaderMode } from '../reading/article-view-reader-mode';
import { isDeranked } from '../../../services/interests/interesting-settings';
import { isSnapshotArticle } from '../../../services/syncing/saved-queue';
import { articleKeywords } from '../signals/article-view-signals';
import { clustersApi } from '../../../services/api/discover/api-clusters';
import type { Article } from '../../../packages/core/types';
import type { ArticleKeyword } from '../../../services/discover/keywords';
import type { ArticleView } from '../article-view';

interface ArticleChangeHost {
    article: Article | null;
    _article: Article | null;
    fetchedBody: { id: string; html: string } | null;
    sanitizedBody: { id: string; source: string | undefined; html: string } | null;
    deranked: boolean;
    keywords: ArticleKeyword[];
    similarOpen: boolean;
    progressArticleId: string | null;
    savedStateGen: number;
    savedForLater: boolean;
    highlightsOn: boolean;
    isConnected: boolean;
    find: { close(restore: boolean): void };
    focusMode: { reset(): void };
    clusterState: { reset(result: unknown, id: string): void };
    duplicatesState: { reset(article: Article | null): void };
    paint(): void;
    ensureRichContent(a: Article): Promise<void>;
    refreshSavedState(): Promise<void>;
}

async function refreshCluster(host: ArticleChangeHost): Promise<void> {
    const id = host.article?.id;
    if (!id) return;
    try {
        const result = await clustersApi.article(id);
        if (!host.isConnected || host.article?.id !== id) return;
        host.clusterState.reset(result, id);
        host.paint();
    } catch {
        // A missing cluster is normal; leave the line off.
    }
}

/** Bookkeeping formerly in updated(), run when the article identity changes. */
export function onArticleChanged(articleView: ArticleView): void {
    const host = articleView as unknown as ArticleChangeHost;
    // A star/read toggle hands the element a new object built from the list
    // row, which has no body. Reapply the body already fetched for it.
    const incoming = host.article;
    if (incoming && !incoming.content && host.fetchedBody?.id === incoming.id) {
        host._article = { ...incoming, content: host.fetchedBody.html };
    }
    if (host.fetchedBody && host.fetchedBody.id !== host.article?.id) host.fetchedBody = null;
    host.sanitizedBody = null;
    host.deranked = host.article ? isDeranked(host.article.id) : false;
    host.keywords = host.article ? articleKeywords(host.article) : [];
    if (host.article?.id !== host.progressArticleId) {
        host.find.close(false);
        host.focusMode.reset();
        host.similarOpen = false;
        flushProgressOnSwitch(articleView);
        host.progressArticleId = host.article?.id ?? null;
        host.savedStateGen++;
        host.savedForLater = false;
        resetArticleTransientStateAction(host as never);
        const saved = beginArticleProgress(articleView);
        if (saved !== null && host.article) {
            void restoreArticleReadingProgress(articleView, host.article.id, saved);
        }
        host.duplicatesState.reset(host.article);
        const current = host.article;
        const snapshot = current !== null && isSnapshotArticle(current);
        const serverBacked = current !== null && !snapshot;
        if ((serverBacked || snapshot) && current && host.highlightsOn) {
            void refreshKeyLinesAction(host as never);
        } else if (current && !current.content) {
            void host.ensureRichContent(current);
        }
        if (serverBacked) {
            void refreshProvenanceAction(host as never);
            void refreshCluster(host);
            void host.refreshSavedState();
            void refreshArticleNoteAction(host as never);
            void loadArticleHighlightsAction(host as never);
        }
    }
    applyArticleReaderMode(host.article);
}
