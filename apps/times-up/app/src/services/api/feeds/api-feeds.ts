import type { Feed } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

export interface FeedDuplicateFeedJson {
    id: string;
    title: string;
    xmlUrl: string;
    siteUrl: string | null;
    folderIds: string[];
    unreadCount: number;
}

export interface FeedDuplicateGroupJson {
    normalizedUrl: string;
    reason: string;
    feeds: FeedDuplicateFeedJson[];
}

export interface FeedMergeJson {
    survivorId: string;
    mergedIds: string[];
    movedFolders: number;
    remappedStates: number;
}

/** Feeds, their foldering, and duplicate merging. */
export class FeedsApi extends ApiDomain {
    add(url: string, folderIds?: string[]): Promise<Feed> {
        return this.post('/feeds', { url, folderIds });
    }

    deleteMany(ids: string[]): Promise<{ ok: true }> {
        return this.del('/feeds', { ids });
    }

    delete(id: string): Promise<{ ok: true }> {
        return this.del(`/feeds/${id}`);
    }

    setFolders(id: string, folderIds: string[]): Promise<{ ok: true }> {
        return this.put(`/feeds/${id}/folders`, { folderIds });
    }

    duplicates(): Promise<{ groups: FeedDuplicateGroupJson[] }> {
        return this.get('/feeds/duplicates');
    }

    merge(survivorId: string, duplicateIds: string[]): Promise<FeedMergeJson> {
        return this.post('/feeds/merge', { survivorId, duplicateIds });
    }
}

export const feedsApi = new FeedsApi();
