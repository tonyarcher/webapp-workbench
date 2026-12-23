import { stripTags } from '../../../../packages/util/text';
import { loadSummaryLength, summarizeBest } from '../../../../packages/ai/ai';
import type { ArticleViewActionsHost } from './article-view-actions-host';

/**
 * Summarizes the open article through the provider layer. The panel stays
 * owned by the article view, so a switched article never receives another
 * article's summary.
 */
export async function summarizeOpenArticle(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a) return;
    host.summaryRequest += 1;
    const request = host.summaryRequest;
    host.summaryOpen = true;
    host.summaryLoading = true;
    host.summaryText = null;
    host.summaryError = null;
    host.paint();
    const stillCurrent = (): boolean => host.summaryRequest === request && host.article?.id === a.id;
    try {
        await host.ensureRichContent(a);
        if (!stillCurrent()) return;
        const current = host.article;
        if (!current) return;
        const text = stripTags(current.content ?? current.summary ?? '');
        if (!text.trim()) {
            host.summaryError = 'This article has no readable text to summarize yet.';
            return;
        }
        const summary = await summarizeBest(current.title, text, loadSummaryLength());
        if (!stillCurrent()) return;
        if (summary.trim()) host.summaryText = summary;
        else host.summaryError = 'The model returned an empty summary. Try again.';
    } catch (error) {
        if (!stillCurrent()) return;
        host.summaryError = error instanceof Error ? error.message : 'Could not summarize this article.';
    } finally {
        if (stillCurrent()) {
            host.summaryLoading = false;
            host.paint();
        }
    }
}
