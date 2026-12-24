import type { Board } from '../../../../packages/core/types';
import { pinBoardEvidence } from '../../../../packages/data/mutations';
import { askApi, boardsApi, sourcesApi } from '../../../../services/api';
import { type EvidenceItem, provenanceApi } from '../../../../services/api/articles/api-provenance';
import { provenanceToMarkdown } from '../../../../services/export/provenance-export';
import { toastError, toastInfo } from '../../../../services/platform/toast';
import { companionSeedQuestion } from '../../signals/article-view-companion';
import { articleKeywords } from '../../signals/article-view-signals';
import { copyText } from '../article-view-copy';
import type { ArticleViewActionsHost } from './article-view-actions-host';

export async function refreshProvenanceAction(host: ArticleViewActionsHost): Promise<void> {
    const id = host.article?.id;
    if (!id) return;
    host.provenanceOpen = true;
    host.provenanceLoading = true;
    host.sourceInfo = null;
    host.paint();
    try {
        const result = await provenanceApi.article(id);
        if (!host.isConnected || host.article?.id !== id) return;
        host.provenance = result;
        if (result) void refreshSourceInfo(host, id, result.source.feedId);
    } catch {
        if (!host.isConnected || host.article?.id !== id) return;
        host.provenance = null;
    } finally {
        if (host.isConnected && host.article?.id === id) {
            host.provenanceLoading = false;
            host.paint();
        }
    }
}

export function toggleProvenanceAction(host: ArticleViewActionsHost): void {
    host.provenanceOpen = !host.provenanceOpen;
    if (host.provenanceOpen && !host.provenance && !host.provenanceLoading) {
        void refreshProvenanceAction(host);
    } else {
        host.paint();
    }
}

/** Source bookkeeping is best-effort: provenance renders without it. */
async function refreshSourceInfo(host: ArticleViewActionsHost, articleId: string, feedId: string): Promise<void> {
    try {
        const info = await sourcesApi.sourceInfo(feedId);
        if (!host.isConnected || host.article?.id !== articleId) return;
        host.sourceInfo = info;
        host.paint();
    } catch {
        if (host.isConnected && host.article?.id === articleId) host.sourceInfo = null;
    }
}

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

export function copyProvenance(host: ArticleViewActionsHost): void {
    const data = host.provenance;
    if (!data) return;
    void copyText(provenanceToMarkdown(data)).then((copied) => {
        if (copied) toastInfo('Evidence copied as markdown');
        else toastError('Could not copy evidence');
    });
}

export function toggleCompanionAction(host: ArticleViewActionsHost): void {
    host.companionOpen = !host.companionOpen;
    host.paint();
    if (host.companionOpen && host.companionResults === null && !host.companionLoading) {
        void refreshCompanionAction(host);
    }
}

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
