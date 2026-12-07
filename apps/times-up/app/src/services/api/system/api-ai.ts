import type { SummaryLength } from '../../../packages/ai/ai';
import type { Article, RowHighlight } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

export interface ServerAiStatus {
    available: boolean;
    provider: string;
    model: string;
}

/** The server's AI endpoints; hidden when the deployment has no provider. */
export class AiApi extends ApiDomain {
    highlights(articleId: string): Promise<RowHighlight> {
        return this.get(`/ai/highlights/${encodeURIComponent(articleId)}`);
    }

    async extract(articleId: string): Promise<{ article: Article; extracted: boolean }> {
        const res = await this.post<{ article: Article; extracted: boolean }>(
            `/articles/${encodeURIComponent(articleId)}/extract`,
        );
        return { article: res.article, extracted: res.extracted === true };
    }

    status(): Promise<ServerAiStatus> {
        return this.get('/ai/status');
    }

    summarize(
        title: string | undefined,
        text: string,
        length: SummaryLength = 'standard',
    ): Promise<{ summary: string }> {
        return this.post('/ai/summarize', { title, text, length });
    }
}

export const aiApi = new AiApi();
