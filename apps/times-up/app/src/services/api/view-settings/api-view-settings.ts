import { ApiDomain } from '../api-domain';

export interface ViewSettingsDocument {
    settings: Record<string, Record<string, unknown>>;
}

/** Account-owned per-view settings document. */
export class ViewSettingsApi extends ApiDomain {
    fetch(): Promise<ViewSettingsDocument> {
        return this.get('/view-settings') as Promise<ViewSettingsDocument>;
    }

    save(settings: Record<string, Record<string, unknown> | null>): Promise<ViewSettingsDocument> {
        return this.put('/view-settings', { settings }) as Promise<ViewSettingsDocument>;
    }
}

export const viewSettingsApi = new ViewSettingsApi();
