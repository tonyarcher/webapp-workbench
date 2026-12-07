import { ApiDomain } from '../api-domain';

export interface MigratePayload {
    folders: Array<{ title: string; sortOrder?: number | undefined }>;
    feeds: Array<{
        url: string;
        title?: string | undefined;
        siteUrl?: string | undefined;
        folderTitles?: string[] | undefined;
    }>;
    states: Array<{
        feedUrl: string;
        guid?: string | undefined;
        link?: string | undefined;
        read: boolean;
        readAt?: number | undefined;
        starred: boolean;
    }>;
    affinity: Array<{ key: string; value: number }>;
}

/** One API domain; methods are the endpoints it owns. */
export class MigrateApi extends ApiDomain {
    async library(
        payload: MigratePayload,
    ): Promise<{ feedsAdded: number; foldersAdded: number; statesQueued: number }> {
        return this.post('/migrate/library', payload);
    }
}

export const migrateApi = new MigrateApi();
