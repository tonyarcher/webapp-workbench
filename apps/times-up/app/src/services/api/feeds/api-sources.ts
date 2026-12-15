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
export interface AdminPrunePreviewResult {
    action: string;
    candidates: number;
    estBytes: number;
    truncated: boolean;
    sampleKeys: string[];
}

export interface AdminPruneApplyResult {
    action: string;
    applied: number;
    detail: string;
}

export interface AdminJobStatus {
    jobId: string;
    label: string;
    schedule: string;
    state: string;
    lastFinishedAt: number | null;
    lastDurationMs: number | null;
    lastError: string | null;
    consecutiveFailures: number;
    paused: boolean;
    runNowAvailable: boolean;
}

export interface AdminJobsResult {
    jobs: AdminJobStatus[];
}

export interface AdminJobActionResult {
    jobId: string;
    paused?: boolean | null;
    ranCount?: number | null;
}

export interface AdminFeedOpsRow {
    feedId: string;
    title: string;
    host: string;
    lastFetchedAt: number | null;
    lastError: string | null;
    consecutiveFailures: number;
    nextAttemptAt: number | null;
    hasEtag: boolean;
    hasLastModified: boolean;
    paused: boolean;
    movedToUrlPresent: boolean;
    articleCount: number;
}

export interface AdminFeedOpsPage {
    feeds: AdminFeedOpsRow[];
}

export interface AdminFeedSummary {
    totalFeeds: number;
    pausedCount: number;
    failingCount: number;
    movedCount: number;
    stalest: AdminFeedOpsRow[];
}

export interface AdminBulkRemovePreview {
    feedCount: number;
    subscriptionCount: number;
    articleCount: number;
    confirmToken: string;
}

export interface AdminBackupObservation {
    recordedAt: number;
    durationMinutes: number;
    ageMinutes: number;
    recordedBy: string;
}

export interface AdminDrillRun {
    ranAt: number;
    result: string;
    detail: string | null;
    ranBy: string;
}

export interface AdminBackupResult {
    latestObservation: AdminBackupObservation | null;
    recentObservations: AdminBackupObservation[];
    lastDrill: AdminDrillRun | null;
    envBackupMinutes: number;
}

export interface AdminImportBatchRow {
    id: string;
    fingerprintPrefix: string;
    state: string;
    parsed: number;
    resolved: number;
    discovered: number;
    failed: number;
    pending: number;
    topicOffset: number;
    sourceOffset: number;
    createdAt: number;
    updatedAt: number;
}

export interface AdminResolverOps {
    enabled: boolean;
    paused: boolean;
    running: boolean;
    pendingSources: number;
    cacheTotal: number;
    cacheWithHost: number;
    cacheWithFeeds: number;
    cacheDueRetries: number;
    lastFinishedAt: number | null;
    lastDurationMs: number | null;
    lastError: string | null;
    consecutiveFailures: number;
    batchSize: number;
    minDelayMs: number;
    hourlyLimit: number;
}

export interface AdminPromotionOps {
    enabled: boolean;
    cachedBuiltAt: number | null;
    cacheAgeMs: number | null;
    rowCount: number;
    reasonCounts: Record<string, number>;
    lastPublishAt: number | null;
    lastPublishOk: boolean | null;
    lastPublishError: string | null;
}

export interface AdminInterestBudgets {
    importEnabled: boolean;
    resolutionEnabled: boolean;
    sensorsEnabled: boolean;
    promotionEnabled: boolean;
    decayEnabled: boolean;
    maxImportsPerDay: number;
    maxImportanceCallsPerDay: number;
    importsToday: number;
}

export interface AdminInterestOpsResult {
    batches: AdminImportBatchRow[];
    resolver: AdminResolverOps;
    promotion: AdminPromotionOps;
    budgets: AdminInterestBudgets;
}

export interface AdminImportCancelPreview {
    batchId: string;
    state: string;
    pending: number;
    confirmToken: string;
}

export interface AdminLatencyBucket {
    label: string;
    count: number;
}

export interface AdminSearchUsage {
    windowDays: number;
    searchCount: number;
    windowHits: number;
    plainCount: number;
    operatorCount: number;
    latencyBuckets: AdminLatencyBucket[];
    p95Bucket: string | null;
}

export interface AdminTriggerReading {
    name: string;
    reading: string;
    threshold: string;
    tripped: boolean | null;
}

export interface AdminSearchOpsResult {
    databaseBytes: number;
    dbTriggerBytes: number;
    articlesBytes: number;
    articleBodiesBytes: number;
    articleStateBytes: number;
    searchTrgmIndexBytes: number;
    articleCount: number;
    search: AdminSearchUsage;
    triggers: AdminTriggerReading[];
}
export interface AdminStorageResult {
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
    articles: number;
    bodiesInDb: number;
    excerptsOffloaded: number;
    articlesPerFeedCap: number;
}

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
