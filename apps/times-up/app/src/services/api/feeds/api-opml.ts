import type { Feed, Folder } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

export interface OpmlImportResult {
    addedFeeds: number;
    addedFolders: number;
    subscribedFeeds: number;
    skippedFeeds: number;
    folders: Folder[];
    feeds: Feed[];
}

/** One API domain; methods are the endpoints it owns. */
export class OpmlApi extends ApiDomain {
    async download(): Promise<string> {
        return this.text('/opml');
    }

    async upload(xml: string): Promise<OpmlImportResult> {
        return this.post('/opml', { xml });
    }
}

export const opmlApi = new OpmlApi();
