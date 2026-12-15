/** Admin DTOs split out of api-sources.ts (500-line budget). Re-exported via services/api. */ export interface AdminPrunePreviewResult {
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
export interface AdminPlatformCount {
    platform: string;
    count: number;
}
export interface AdminAlertOpsRow {
    id: string;
    title: string;
    pushEnabled: boolean;
    hitCount: number;
    deliveredBaseline: number;
}
export interface AdminQuietReadback {
    enabled: boolean;
    startMinute: number;
    endMinute: number;
    zoneId: string | null;
    currentlyQuiet: boolean;
}
export interface AdminPushOpsResult {
    subscriptionTotal: number;
    subscriptionUsers: number;
    subscriptionsByPlatform: AdminPlatformCount[];
    operatorSubscriptions: number;
    sent30d: number;
    gone30d: number;
    failed30d: number;
    briefingsToday: number;
    pendingAlerts: number;
    pendingClusters: number;
    alerts: AdminAlertOpsRow[];
    notificationsEnabled: boolean;
    quietHours: AdminQuietReadback;
}
export interface AdminPushTestSendResult {
    subscriptions: number;
    sent: number;
    gone: number;
    failed: number;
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

export interface AdminAuditTimelineRow {
    id: string;
    actor: string;
    action: string;
    detail: string;
    createdAt: number;
}

export interface AdminAuditTimelineResult {
    rows: AdminAuditTimelineRow[];
    retentionDays: number;
}

export interface AdminAuditExportResult {
    format: string;
    content: string;
}

export interface AdminCountByKey {
    key: string;
    count: number;
}

export interface AdminAccessResult {
    windowDays: number;
    authRejections: AdminCountByKey[];
    httpByStatusClass: AdminCountByKey[];
    adminByStatusClass: AdminCountByKey[];
    httpLatencyBuckets: AdminCountByKey[];
    auditRetentionDays: number;
    userApiAuthNote: string;
}

export interface AdminSettingRow {
    key: string;
    description: string;
    kind: string;
    currentValue: string;
    source: string;
    envName: string;
    minValue: number | null;
    maxValue: number | null;
    hotReloadable: boolean;
    stagedValue: string | null;
}

export interface AdminSettingPreview {
    key: string;
    value: string;
    effect: string;
    dryRunCount: number | null;
    confirmToken: string;
}
