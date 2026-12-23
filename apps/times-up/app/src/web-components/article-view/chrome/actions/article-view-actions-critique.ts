import { completeWithAi } from '../../../../packages/ai/providers';
import { argumentRequest, critiqueRequest } from '../../../../packages/ai/critique-prompt';
import { stripTags } from '../../../../packages/util/text';
import type { CritiqueMode } from '../../content/critique/article-view-critique';
import type { ArticleViewActionsHost } from './article-view-actions-host';

/**
 * Runs one critique action on the open article. Like the summary, the request
 * is token-guarded so a switched article or a dismissed panel never receives
 * the answer.
 */
export async function runCritique(host: ArticleViewActionsHost, mode: CritiqueMode): Promise<void> {
    const a = host.article;
    if (!a) return;
    host.critiqueRequest += 1;
    const request = host.critiqueRequest;
    host.critiqueOpen = true;
    host.critiqueMode = mode;
    host.critiqueLoading = true;
    host.critiqueText = null;
    host.critiqueError = null;
    host.paint();
    const stillCurrent = (): boolean => host.critiqueRequest === request && host.article?.id === a.id;
    try {
        await host.ensureRichContent(a);
        if (!stillCurrent()) return;
        const current = host.article;
        if (!current) return;
        const text = stripTags(current.content ?? current.summary ?? '');
        if (!text.trim()) {
            host.critiqueError = 'This article has no readable text to critique yet.';
            return;
        }
        const pair =
            mode === 'critique' ? critiqueRequest(current.title, text) : argumentRequest(mode, current.title, text);
        const answer = await completeWithAi({ kind: 'prompt', prompt: pair.prompt, system: pair.system });
        if (!stillCurrent()) return;
        if (answer.trim()) host.critiqueText = answer;
        else host.critiqueError = 'The model returned an empty response. Try again.';
    } catch (error) {
        if (!stillCurrent()) return;
        host.critiqueError = error instanceof Error ? error.message : 'Could not critique this article.';
    } finally {
        if (stillCurrent()) {
            host.critiqueLoading = false;
            host.paint();
        }
    }
}
