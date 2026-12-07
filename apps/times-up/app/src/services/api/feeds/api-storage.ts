import { ApiDomain } from '../api-domain';

/** Storage tier status. Sizes are bytes; no article ids or payloads cross this boundary. */
export interface StorageStatus {
    objectStoreEnabled: boolean;
    offloadEnabled: boolean;
    requirePressure: boolean;
    databaseBytes: number;
    dbTriggerBytes: number;
    backupMinutes: number;
    backupTriggerMinutes: number;
    pressureTriggered: boolean;
    purgeEnabled: boolean;
    purgeAfterDays: number;
}

/** Body storage pressure and purge controls. Article rows are never deleted here. */
export class StorageApi extends ApiDomain {
    status(): Promise<StorageStatus> {
        return this.get('/storage/status');
    }

    async purge(): Promise<number> {
        const res = await this.post<{ purged?: number }>('/storage/purge');
        return typeof res.purged === 'number' ? res.purged : 0;
    }
}

export const storageApi = new StorageApi();
