import { stripTags } from '../../../../packages/util/text';
import type { Article } from '../../../../packages/core/types';
import { recordUsage } from '../../../../services/storage/usage';
import { loadRowHighlights, setHighlightsEnabled } from '../../../../services/content/highlights';
import { articleKeywords } from '../../signals/article-view-signals';
import type { ArticleViewActionsHost } from './article-view-actions-host';

const MAX_EXTRACT_TEXT_CHARS = 1200;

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
    if (host.article?.id !== a.id || !host.highlightsOn) return;
    host.keyLines = result;
    host.keyLinesLoading = false;
    host.paint();
}

export async function ensureRichContent(host: ArticleViewActionsHost, a: Article): Promise<void> {
    const open = (): Article | null => (host.article?.id === a.id ? host.article : null);
    host.bodyLoading = true;
    host.paint();
    try {
        const snapshot = a.snapshotSource;
        if (snapshot) {
            const { boardsApi, savedApi } = await import('../../../../services/api');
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
        const { aiApi, articlesApi } = await import('../../../../services/api');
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
