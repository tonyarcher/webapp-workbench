import { ApiDomain } from '../api-domain';
import { apiFetch } from '../api-client';
import type { ArticleHighlight, HighlightNoteEntry } from '../../../packages/core/types';

export interface CreateHighlightInput {
    quote: string;
    prefix?: string | undefined;
    suffix?: string | undefined;
    color: string;
    note?: string | undefined;
}

export interface UpdateHighlightInput {
    color?: string | undefined;
    note?: string | undefined;
}

/** C5 highlights and margin notes: the reader's anchored passages per article. */
export class HighlightsApi extends ApiDomain {
    list(articleId: string): Promise<ArticleHighlight[]> {
        return this.get(`/articles/${encodeURIComponent(articleId)}/highlights`);
    }

    create(articleId: string, input: CreateHighlightInput): Promise<ArticleHighlight> {
        return this.post(`/articles/${encodeURIComponent(articleId)}/highlights`, input);
    }

    update(articleId: string, highlightId: string, input: UpdateHighlightInput): Promise<ArticleHighlight> {
        return apiFetch(`/articles/${encodeURIComponent(articleId)}/highlights/${encodeURIComponent(highlightId)}`, {
            method: 'PATCH',
            body: JSON.stringify(input),
        }) as Promise<ArticleHighlight>;
    }

    remove(articleId: string, highlightId: string): Promise<{ ok: true }> {
        return this.del(`/articles/${encodeURIComponent(articleId)}/highlights/${encodeURIComponent(highlightId)}`);
    }

    notes(): Promise<HighlightNoteEntry[]> {
        return this.get('/highlights');
    }
}

export const highlightsApi = new HighlightsApi();
