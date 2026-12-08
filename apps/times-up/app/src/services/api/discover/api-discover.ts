import { ApiDomain } from '../api-domain';
import type { SimilarFeedsResponse } from '../../../packages/core/types';

/** E2 more-like-this feed recommendations (co-read counts + topic overlap). */
export class DiscoverApi extends ApiDomain {
    similarFeeds(feedId: string): Promise<SimilarFeedsResponse> {
        return this.get(`/feeds/${encodeURIComponent(feedId)}/similar`);
    }
}

export const discoverApi = new DiscoverApi();
