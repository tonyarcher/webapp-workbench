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

export interface RawHtmlResult {
    html: string;
    finalUrl: string;
}

export interface ClientSubmitItem {
    title: string;
    link: string;
    summary?: string | undefined;
    content?: string | undefined;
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

export interface ActorResolveResult {
    actorId: string;
    handle: string;
    name: string;
    url: string;
    outbox: string;
    iconUrl?: string | null;
}

export interface AtprotocolResolveResult {
    did: string;
    handle: string;
    name: string;
    url: string;
    avatarUrl?: string | null;
}

export interface YoutubeResolveResult {
    kind: string;
    channelId?: string | null;
    playlistId?: string | null;
    handle?: string | null;
    title: string;
    url: string;
    avatarUrl?: string | null;
}

export interface RedditResolveResult {
    kind: string;
    name: string;
    title: string;
    url: string;
    iconUrl?: string | null;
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
import type {
    AdminAccessResult,
    AdminAuditExportResult,
    AdminAuditTimelineResult,
    AdminBackupObservation,
    AdminBackupResult,
    AdminBulkRemovePreview,
    AdminDrillRun,
    AdminFeedOpsPage,
    AdminFeedSummary,
    AdminImportCancelPreview,
    AdminInterestOpsResult,
    AdminJobActionResult,
    AdminJobsResult,
    AdminPromotionOps,
    AdminPruneApplyResult,
    AdminPrunePreviewResult,
    AdminPushOpsResult,
    AdminPushTestSendResult,
    AdminSearchOpsResult,
    AdminSettingPreview,
    AdminSettingRow,
    AdminStorageResult,
} from './api-sources-admin';

export interface SourcePolicyResult {
    deniedHosts: string[];
    allowedHosts: string[];
    pausedKinds: string[];
}

export interface SourcePolicyUpdate {
    deniedHosts: string[];
    allowedHosts: string[];
    pausedKinds: string[];
}

export interface ConnectorAuditResult {
    id: string;
    action: string;
    detail: string;
    createdAt: number;
}

export interface ConnectorCapabilitiesResult {
    supportsPush: boolean;
    supportsAuth: boolean;
    supportsIncremental: boolean;
    bestEffort: boolean;
}

/** Server-side source bookkeeping for one feed (P12 source-info endpoint). */
export interface SourceInfoResult {
    feedId: string;
    connectorId?: string | null;
    connectorVersion?: string | null;
    sourceKind: string;
    lastRunAt?: string | null;
    lastError?: string | null;
    nextAttemptAt?: string | null;
    consecutiveFailures: number;
    blockedByRobotsAt?: string | null;
    capabilities: ConnectorCapabilitiesResult;
}

export interface NewsletterAddressResult {
    enabled: boolean;
    inboundPath?: string | null;
    token?: string | null;
    pendingCount: number;
}

export interface NewsletterSenderResult {
    id: string;
    email: string;
    displayName?: string | null;
    status: string;
    firstSeenAt: string;
    lastSeenAt: string;
}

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

    add(url: string, selector?: string, urls?: string[], browser?: boolean): Promise<Feed> {
        return this.post('/sources', {
            url,
            ...(selector ? { selector } : {}),
            ...(urls ? { urls } : {}),
            ...(browser ? { browser: true } : {}),
        });
    }

    rawHtml(url: string): Promise<RawHtmlResult> {
        return this.post('/sources/raw-html', { url });
    }

    submitClientItems(feedId: string, items: ClientSubmitItem[]): Promise<{ saved: number }> {
        return this.post(`/feeds/${feedId}/client-items`, { items });
    }

    resolveActivityPub(handle: string): Promise<ActorResolveResult> {
        return this.post('/sources/activitypub/resolve', { handle });
    }

    followActivityPub(handle: string): Promise<Feed> {
        return this.post('/sources/activitypub', { handle });
    }

    resolveAtprotocol(handle: string): Promise<AtprotocolResolveResult> {
        return this.post('/sources/atprotocol/resolve', { handle });
    }

    followAtprotocol(handle: string): Promise<Feed> {
        return this.post('/sources/atprotocol', { handle });
    }

    resolveReddit(input: string): Promise<RedditResolveResult> {
        return this.post('/sources/reddit/resolve', { input });
    }

    followReddit(input: string): Promise<Feed> {
        return this.post('/sources/reddit', { input });
    }

    resolveYoutube(input: string): Promise<YoutubeResolveResult> {
        return this.post('/sources/youtube/resolve', { input });
    }

    adminPrunePreview(action: string): Promise<AdminPrunePreviewResult> {
        return this.post(`/admin/storage/prune/${action}/preview`, {});
    }

    adminPruneApply(action: string): Promise<AdminPruneApplyResult> {
        return this.post(`/admin/storage/prune/${action}/apply`, {});
    }

    adminJobs(): Promise<AdminJobsResult> {
        return this.get('/admin/jobs');
    }

    adminJobPause(jobId: string): Promise<AdminJobActionResult> {
        return this.post(`/admin/jobs/${jobId}/pause`, {});
    }

    adminJobResume(jobId: string): Promise<AdminJobActionResult> {
        return this.post(`/admin/jobs/${jobId}/resume`, {});
    }

    adminJobRunNow(jobId: string): Promise<AdminJobActionResult> {
        return this.post(`/admin/jobs/${jobId}/run-now`, {});
    }

    adminFeedOps(ids?: string[]): Promise<AdminFeedOpsPage> {
        const query = ids && ids.length > 0 ? `?ids=${ids.map(encodeURIComponent).join(',')}` : '';
        return this.get(`/admin/feeds/ops${query}`);
    }

    adminFeedSummary(limit?: number): Promise<AdminFeedSummary> {
        const query = limit === undefined ? '' : `?limit=${limit}`;
        return this.get(`/admin/feeds/ops/summary${query}`);
    }

    adminFeedPause(feedId: string): Promise<void> {
        return this.post(`/admin/feeds/${feedId}/pause`, {});
    }

    adminFeedResume(feedId: string): Promise<void> {
        return this.post(`/admin/feeds/${feedId}/resume`, {});
    }

    adminFeedRefetch(feedId: string): Promise<void> {
        return this.post(`/admin/feeds/${feedId}/refetch`, {});
    }

    adminFeedMovedAccept(feedId: string): Promise<void> {
        return this.post(`/admin/feeds/${feedId}/moved/accept`, {});
    }

    adminFeedMovedSkip(feedId: string): Promise<void> {
        return this.post(`/admin/feeds/${feedId}/moved/skip`, {});
    }

    adminFeedsBulkPreview(ids: string[]): Promise<AdminBulkRemovePreview> {
        return this.post('/admin/feeds/bulk-remove/preview', { ids });
    }

    adminFeedsBulkApply(ids: string[], confirmToken: string): Promise<void> {
        return this.post('/admin/feeds/bulk-remove/apply', { ids, confirmToken });
    }

    adminBackup(): Promise<AdminBackupResult> {
        return this.get('/admin/backup');
    }

    adminBackupObserve(durationMinutes: number, ageMinutes: number): Promise<AdminBackupObservation> {
        return this.post('/admin/backup/observations', { durationMinutes, ageMinutes });
    }

    adminBackupDrillRun(): Promise<AdminDrillRun> {
        return this.post('/admin/backup/drill/run', {});
    }

    adminBackupChecklist(step: string, done: boolean): Promise<void> {
        return this.post('/admin/backup/checklist', { step, done });
    }

    adminInterestOps(): Promise<AdminInterestOpsResult> {
        return this.get('/admin/interests/ops');
    }

    adminInterestBatchPause(batchId: string): Promise<void> {
        return this.post(`/admin/interests/import/${batchId}/pause`, {});
    }

    adminInterestBatchResume(batchId: string): Promise<void> {
        return this.post(`/admin/interests/import/${batchId}/resume`, {});
    }

    adminInterestBatchCancelPreview(batchId: string): Promise<AdminImportCancelPreview> {
        return this.post(`/admin/interests/import/${batchId}/cancel/preview`, {});
    }

    adminInterestBatchCancel(batchId: string, confirmToken: string): Promise<void> {
        return this.post(`/admin/interests/import/${batchId}/cancel`, { confirmToken });
    }

    adminInterestResolverPause(): Promise<void> {
        return this.post('/admin/interests/resolver/pause', {});
    }

    adminInterestResolverResume(): Promise<void> {
        return this.post('/admin/interests/resolver/resume', {});
    }

    adminInterestPromotionRebuild(): Promise<AdminPromotionOps> {
        return this.post('/admin/interests/promotion/rebuild', {});
    }
    adminSearchOps(): Promise<AdminSearchOpsResult> {
        return this.get('/admin/search/ops');
    }

    adminPushOps(): Promise<AdminPushOpsResult> {
        return this.get('/admin/push/ops');
    }

    adminPushTestSend(): Promise<AdminPushTestSendResult> {
        return this.post('/admin/push/test-send', {});
    }

    adminAuditTimeline(actionPrefix?: string, actor?: string, dayPart?: string): Promise<AdminAuditTimelineResult> {
        const params = new URLSearchParams();
        if (actionPrefix) params.set('actionPrefix', actionPrefix);
        if (actor) params.set('actor', actor);
        if (dayPart) params.set('dayPart', dayPart);
        const query = params.toString();
        return this.get(`/admin/audit/timeline${query ? '?' + query : ''}`);
    }

    adminAuditExport(
        format: string,
        actionPrefix?: string,
        actor?: string,
        dayPart?: string,
    ): Promise<AdminAuditExportResult> {
        const params = new URLSearchParams({ format });
        if (actionPrefix) params.set('actionPrefix', actionPrefix);
        if (actor) params.set('actor', actor);
        if (dayPart) params.set('dayPart', dayPart);
        return this.get(`/admin/audit/export?${params.toString()}`);
    }

    adminAccess(): Promise<AdminAccessResult> {
        return this.get('/admin/access');
    }

    adminFlags(): Promise<AdminSettingRow[]> {
        return this.get('/admin/flags');
    }

    adminFlagPreview(key: string, value: string): Promise<AdminSettingPreview> {
        return this.post(`/admin/flags/${key}/preview`, { value });
    }

    adminFlagApply(key: string, value: string, confirmToken: string): Promise<AdminSettingRow> {
        return this.post(`/admin/flags/${key}/apply`, { value, confirmToken });
    }

    adminFlagRevert(key: string): Promise<AdminSettingRow> {
        return this.post(`/admin/flags/${key}/revert`, {});
    }

    adminStorageStatus(): Promise<AdminStorageResult> {
        return this.get('/admin/storage/status');
    }

    sourcePolicy(): Promise<SourcePolicyResult> {
        return this.get('/source-policies');
    }

    updateSourcePolicy(body: SourcePolicyUpdate): Promise<SourcePolicyResult> {
        return this.put('/source-policies', body);
    }

    auditTrail(limit = 50): Promise<ConnectorAuditResult[]> {
        return this.get(`/audit?limit=${limit}`);
    }

    sourceInfo(feedId: string): Promise<SourceInfoResult> {
        return this.get(`/feeds/${feedId}/source`);
    }

    followYoutube(input: string): Promise<Feed> {
        return this.post('/sources/youtube', { input });
    }

    newsletterAddress(): Promise<NewsletterAddressResult> {
        return this.get('/newsletter/address');
    }

    regenerateNewsletterAddress(): Promise<NewsletterAddressResult> {
        return this.post('/newsletter/address/regenerate', {});
    }

    disableNewsletterAddress(): Promise<void> {
        return this.post('/newsletter/address/disable', {});
    }

    newsletterSenders(): Promise<NewsletterSenderResult[]> {
        return this.get('/newsletter/senders');
    }

    approveNewsletterSender(id: string): Promise<void> {
        return this.post(`/newsletter/senders/${id}/approve`, {});
    }

    blockNewsletterSender(id: string): Promise<void> {
        return this.post(`/newsletter/senders/${id}/block`, {});
    }
}

export const sourcesApi = new SourcesApi();
