import type { Article } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

export interface FrontPageParams {
    since?: number | undefined;
    unreadOnly?: boolean | undefined;
    limit?: number | undefined;
}

export interface FrontPageJson {
    generatedAt: number;
    articles: Article[];
}

/** One API domain; methods are the endpoints it owns. */
export class FrontPageApi extends ApiDomain {
    async fetch(params: FrontPageParams = {}): Promise<FrontPageJson> {
        const q = new URLSearchParams();
        if (params.since) q.set('since', String(params.since));
        if (params.unreadOnly) q.set('unreadOnly', '1');
        if (params.limit) q.set('limit', String(params.limit));
        return this.get(`/front-page?${q}`);
    }
}

export const frontPageApi = new FrontPageApi();
