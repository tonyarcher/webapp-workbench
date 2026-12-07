import { ApiDomain } from '../api-domain';

/** Excerpt-only read for a row that scrolled into view. Never fetches a body. */
export class ExcerptsApi extends ApiDomain {
    async article(articleId: string): Promise<string | null> {
        const res = await this.get<{ excerpt?: string | null }>(`/articles/${encodeURIComponent(articleId)}/excerpt`);
        return typeof res.excerpt === 'string' ? res.excerpt : null;
    }
}

export const excerptsApi = new ExcerptsApi();
