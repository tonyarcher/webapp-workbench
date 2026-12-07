import type { Article } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

/** One article row by id, for deep links and snapshot reloads. */
export class ArticleDetailApi extends ApiDomain {
    byId(id: string): Promise<Article> {
        return this.get(`/articles/${encodeURIComponent(id)}`);
    }
}

export const articleDetailApi = new ArticleDetailApi();
