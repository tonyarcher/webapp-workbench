import type { CorrectionKind } from '../../filters/corrections';
import { ApiDomain } from '../api-domain';

/** One row from GET /corrections (L5 radar over subscribed feeds). */
export interface CorrectionRow {
    articleId: string;
    title: string;
    link?: string | undefined;
    feedTitle?: string | undefined;
    kind: CorrectionKind;
    matched: string;
    snippet: string;
    publishedAt: number;
}

function parseCorrection(value: unknown): CorrectionRow | null {
    if (typeof value !== 'object' || value === null) return null;
    const row = value as Record<string, unknown>;
    if (typeof row['articleId'] !== 'string' || typeof row['title'] !== 'string') return null;
    if (typeof row['kind'] !== 'string' || typeof row['snippet'] !== 'string') return null;
    return {
        articleId: row['articleId'],
        title: row['title'],
        link: typeof row['link'] === 'string' ? row['link'] : undefined,
        feedTitle: typeof row['feedTitle'] === 'string' ? row['feedTitle'] : undefined,
        kind: row['kind'] as CorrectionKind,
        matched: typeof row['matched'] === 'string' ? row['matched'] : '',
        snippet: row['snippet'],
        publishedAt: typeof row['publishedAt'] === 'number' ? row['publishedAt'] : 0,
    };
}

/** Corrections the reader's feeds have issued recently. */
export class CorrectionsApi extends ApiDomain {
    async list(hours = 72, limit = 50): Promise<CorrectionRow[]> {
        const data = await this.get<{ items?: unknown }>(`/corrections?hours=${hours}&limit=${limit}`);
        if (!Array.isArray(data.items)) return [];
        return data.items.flatMap((item) => {
            const parsed = parseCorrection(item);
            return parsed ? [parsed] : [];
        });
    }
}

export const correctionsApi = new CorrectionsApi();
