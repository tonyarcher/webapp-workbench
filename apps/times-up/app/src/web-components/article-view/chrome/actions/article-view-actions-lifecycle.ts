import { resetArticleNoteState } from '../../content/article-view-notes';
import { resetTermState } from '../../reading/article-view-explain';
import { persistReadingProgress } from '../../reading/article-view-progress';
import type { ArticleViewActionsHost } from './article-view-actions-host';

export function emitClose(host: ArticleViewActionsHost): void {
    persistReadingProgress(host as never);
    host.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
}

export function resetArticleTransientState(host: ArticleViewActionsHost): void {
    host.keyLines = null;
    host.keyLinesLoading = false;
    host.provenance = null;
    host.sourceInfo = null;
    host.companionOpen = false;
    host.companionLoading = false;
    host.companionResults = null;
    host.companionError = null;
    host.critiqueOpen = false;
    host.critiqueRequest += 1;
    host.critiqueLoading = false;
    host.critiqueMode = null;
    host.critiqueText = null;
    host.critiqueError = null;
    host.summaryOpen = false;
    host.summaryRequest += 1;
    host.summaryLoading = false;
    host.summaryText = null;
    host.summaryError = null;
    resetTermState(host as never);
    host.provenanceLoading = false;
    host.provenanceOpen = false;
    host.highlightsOn = false;
    host.evidencePickerFor = null;
    host.evidenceBoards = [];
    resetArticleNoteState(host as never);
    host.clusterState.reset(null, null);
    host.duplicatesState.reset(null);
    host.bodyLoading = false;
    host.articleHighlights = [];
    host.activeHighlightId = null;
    host.pendingAnchor = null;
    host.highlightDraft = '';
    host.highlightBarOpen = false;
    host.similarFeedsOpen = false;
    host.prevDeranked = false;
    host.prevStarred = false;
}
