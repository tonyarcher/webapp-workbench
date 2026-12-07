import type { Feed } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

export interface ScrapeCandidate {
    title: string;
    url: string;
    published?: number | null;
    summary?: string | null;
    elementSelector?: string | null;
}

export interface ScrapeStrategy {
    id: string;
    label: string;
    confidence: number;
    selector?: string | null;
    candidates: ScrapeCandidate[];
}

export interface ScrapePreview {
    html: string;
    baseUrl: string;
    title?: string | null;
    strategies: ScrapeStrategy[];
}

export interface DiscoveredFeed {
    url: string;
    title: string;
    type: string;
    source: string;
    confidence: number;
    recentTitles: string[];
    lastPublished?: number | null;
}

export interface DiscoveryResult {
    baseUrl: string;
    siteTitle?: string | null;
    feeds: DiscoveredFeed[];
}

export interface FeedPreviewItemJson {
    title: string;
    publishedAt?: number | null;
    link?: string | null;
}

export interface FeedPreviewJson {
    url: string;
    title: string;
    siteUrl?: string | null;
    itemCount: number;
    recentItems: FeedPreviewItemJson[];
    lastPublishedAt?: number | null;
    averageIntervalHours?: number | null;
}

/** Discovering a feed behind a page, and previewing what a source yields. */
export class SourcesApi extends ApiDomain {
    previewFeed(url: string): Promise<FeedPreviewJson> {
        return this.post('/feeds/preview', { url });
    }

    discover(url: string): Promise<DiscoveryResult> {
        return this.post('/sources/discover', { url });
    }

    preview(url: string, selector?: string): Promise<ScrapePreview> {
        return this.post('/sources/preview', { url, ...(selector ? { selector } : {}) });
    }

    add(url: string, selector?: string, urls?: string[]): Promise<Feed> {
        return this.post('/sources', { url, ...(selector ? { selector } : {}), ...(urls ? { urls } : {}) });
    }
}

export const sourcesApi = new SourcesApi();
