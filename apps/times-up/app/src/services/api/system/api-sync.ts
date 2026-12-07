import { ApiDomain } from '../api-domain';

/** Asking the server to sync the reader's feeds. */
export class SyncApi extends ApiDomain {
    request(scope?: 'all' | { feedIds: string[] }): Promise<{ queued: number }> {
        return this.post('/sync', { scope });
    }
}

export const syncApi = new SyncApi();
