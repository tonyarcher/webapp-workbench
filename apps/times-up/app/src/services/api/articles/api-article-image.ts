import { ApiDomain } from '../api-domain';

const HTTP_URL = /^https?:\/\//i;

/** Ask the API for the image the publisher advertises on the article page. */
export class ArticleImageApi extends ApiDomain {
    async article(articleId: string): Promise<string | undefined> {
        const json = await this.post<{ image?: unknown }>(`/articles/${encodeURIComponent(articleId)}/image`);
        const image = json?.image;
        if (typeof image !== 'string') return undefined;
        return HTTP_URL.test(image) ? image : undefined;
    }
}

export const articleImageApi = new ArticleImageApi();
