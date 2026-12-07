import type { OpmlImportResult } from '../feeds/api-opml';
import { ApiDomain } from '../api-domain';

export interface BundleFeedJson {
    title: string;
    xmlUrl: string;
    htmlUrl?: string | null;
}

export interface BundleJson {
    id: string;
    title: string;
    description: string;
    topic: string;
    updatedAt: string;
    updateNotes: string;
    feeds: BundleFeedJson[];
    feedCount: number;
}

/** One API domain; methods are the endpoints it owns. */
export class BundlesApi extends ApiDomain {
    async list(): Promise<BundleJson[]> {
        const res = await this.get<{ bundles?: BundleJson[] }>('/bundles');
        return Array.isArray(res.bundles) ? res.bundles : [];
    }

    async install(id: string): Promise<OpmlImportResult> {
        return this.post(`/bundles/${encodeURIComponent(id)}/import`);
    }
}

export const bundlesApi = new BundlesApi();
