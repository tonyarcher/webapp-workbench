import type { Theme } from '../../packages/core/theme';
import type { NotificationState } from '../../services/alerts/notifications';
import type { QuietHours } from '../../services/alerts/quiet-hours';
import type {
    ActorResolveResult,
    AtprotocolResolveResult,
    DiscoveredFeed,
    NewsletterAddressResult,
    NewsletterSenderResult,
    RedditResolveResult,
    ScrapeCandidate,
    ScrapePreview,
    YoutubeResolveResult,
} from '../../services/api';
import type { BriefingSchedule } from '../../services/brief/briefing-schedule';
import type { ShareTarget } from '../../services/export/share';
import type { ReaderMode } from '../../services/reading/reader-mode';
import { SettingsSectionBase } from './dom';
import type { ExportFormat } from './feeds';
import { AdminAuditOpsSection, type AdminAuditOpsUiState } from './forms/admin/settings-section-admin-audit-ops';
import { AdminFlagsOpsSection, type AdminFlagsOpsUiState } from './forms/admin/settings-section-admin-flags-ops';
import {
    AdminInterestOpsSection,
    type AdminInterestOpsUiState,
} from './forms/admin/settings-section-admin-interest-ops';
import { AdminPushOpsSection, type AdminPushOpsUiState } from './forms/admin/settings-section-admin-push-ops';
import { AdminSearchOpsSection, type AdminSearchOpsUiState } from './forms/admin/settings-section-admin-search-ops';
import { AdminBackupSection, type AdminBackupUiState } from './forms/settings-section-admin-backup';
import { AdminFeedOpsSection, type AdminFeedOpsUiState } from './forms/settings-section-admin-feed-ops';
import { AdminJobsSection, type AdminJobsUiState } from './forms/settings-section-admin-jobs';
import { AboutSection } from './sections/settings-section-about';
import type { AdminStorageUiState } from './sections/settings-section-admin-storage';
import { AdminStorageSection } from './sections/settings-section-admin-storage';
import { AppearanceSection } from './sections/settings-section-appearance';
import { NotificationsSection } from './sections/settings-section-notifications';
import { ReaderSection } from './sections/settings-section-reader';
import { SharingSection } from './sections/settings-section-sharing';
import type { SourcePolicyUiState } from './sections/settings-section-source-policy';
import { SourcePolicySection } from './sections/settings-section-source-policy';
import { UsageSection } from './sections/settings-section-usage';
import type { WeeklyPicksUiState } from './sections/settings-section-weekly-picks';
import { WeeklyPicksSection } from './sections/settings-section-weekly-picks';

/** The element's public surface, as the section builders need it. */
export interface PanelHost {
    theme: Theme;
    adding: boolean;
    busy: boolean;
    migrating: boolean;
    status: string;
    statusError: boolean;
    importReportText: string;
    wk: WeeklyPicksUiState;
    sp: SourcePolicyUiState;
    mastodonHost: string;
    shareStatus: string;
    shareStatusError: boolean;
    shareTargets: ShareTarget[];
    readerMode: ReaderMode;
    showHistory: boolean;
    usageEnabled: boolean;
    scrapeOpen: boolean;
    scrapeBusy: boolean;
    scrapeStatus: string;
    scrapeStatusError: boolean;
    scrapeCandidates: ScrapeCandidate[];
    scrapeSelected: string[];
    scrapePreview: ScrapePreview | null;
    scrapeStrategyId: string;
    scrapeBrowser: boolean;
    discoverOpen: boolean;
    discoverBusy: boolean;
    discoverStatus: string;
    discoverStatusError: boolean;
    discovered: DiscoveredFeed[];
    apBusy: boolean;
    apStatus: string;
    apStatusError: boolean;
    apActor: ActorResolveResult | null;
    atpBusy: boolean;
    atpStatus: string;
    atpStatusError: boolean;
    atpActor: AtprotocolResolveResult | null;
    ytBusy: boolean;
    ytStatus: string;
    ytStatusError: boolean;
    ytSource: YoutubeResolveResult | null;
    rdBusy: boolean;
    rdStatus: string;
    rdStatusError: boolean;
    rdSource: RedditResolveResult | null;
    nlBusy: boolean;
    nlStatus: string;
    nlStatusError: boolean;
    nlAddress: NewsletterAddressResult | null;
    nlSenders: NewsletterSenderResult[];
    onThemeClick: (event: Event) => void;
    setReaderMode: (mode: ReaderMode) => void;
    toggleShareTarget: (target: ShareTarget, checked: boolean) => void;
    submitMastodonHost: () => void;
    openAdd: () => void;
    cancelAdd: () => void;
    submitAdd: () => void;
    openMuteFilters: () => void;
    onImportClick: () => void;
    onImportFile: (event: Event) => void;
    onExport: () => void;
    exportFormat: ExportFormat;
    onExportFormat: (format: ExportFormat) => void;
    onMigrate: () => void;
    toggleHistory: () => void;
    setUsageEnabled: (enabled: boolean) => void;
    openScrape: () => void;
    cancelScrape: () => void;
    previewScrapePage: () => void;
    followScrapePage: () => void;
    toggleScrapeCandidate: (url: string, checked: boolean) => void;
    selectScrapeStrategy: (id: string) => void;
    toggleScrapeBrowser: (checked: boolean) => void;
    openDiscover: () => void;
    cancelDiscover: () => void;
    discoverSite: () => void;
    subscribeToFeed: (feed: DiscoveredFeed) => void;
    resolveActivityPub: () => void;
    followActivityPub: () => void;
    resolveAtprotocol: () => void;
    followAtprotocol: () => void;
    resolveYoutube: () => void;
    followYoutube: () => void;
    resolveReddit: () => void;
    followReddit: () => void;
    loadNewsletter: () => void;
    regenerateNewsletter: () => void;
    disableNewsletter: () => void;
    approveNewsletterSender: (id: string) => void;
    loadWeeklyPicks: () => void;
    enableWeeklyPicks: () => void;
    disableWeeklyPicks: () => void;
    regenerateWeeklyPicks: () => void;
    loadSourcePolicy: () => void;
    admin: AdminStorageUiState;
    jobs: AdminJobsUiState;
    feedOps: AdminFeedOpsUiState;
    backup: AdminBackupUiState;
    interestOps: AdminInterestOpsUiState;
    searchOps: AdminSearchOpsUiState;
    pushOps: AdminPushOpsUiState;
    auditOps: AdminAuditOpsUiState;
    flagsOps: AdminFlagsOpsUiState;
    loadAdminStorage: () => void;
    loadAdminJobs: () => void;
    loadAdminFeedOps: () => void;
    setFeedPaused: (feedId: string, paused: boolean) => void;
    refetchFeed: (feedId: string) => void;
    acceptFeedMoved: (feedId: string) => void;
    skipFeedMoved: (feedId: string) => void;
    previewFeedBulkRemove: () => void;
    applyFeedBulkRemove: () => void;
    loadAdminFlagsOps: () => void;
    previewAdminFlag: (key: string) => void;
    applyAdminFlag: (key: string) => void;
    revertAdminFlag: (key: string) => void;
    loadAdminAuditOps: () => void;
    exportAdminAudit: (format: string) => void;
    loadAdminPushOps: () => void;
    sendPushTest: () => void;
    loadAdminSearchOps: () => void;
    loadAdminInterestOps: () => void;
    setInterestBatchPaused: (batchId: string, paused: boolean) => void;
    cancelInterestBatch: (batchId: string) => void;
    setInterestResolverPaused: (paused: boolean) => void;
    rebuildInterestPromotion: () => void;
    loadAdminBackup: () => void;
    recordBackupObservation: (durationMinutes: number, ageMinutes: number) => void;
    runBackupDrill: () => void;
    setChecklistStep: (step: string, done: boolean) => void;
    setJobPaused: (jobId: string, paused: boolean) => void;
    runJobNow: (jobId: string) => void;
    previewPruneAction: (action: string) => void;
    applyPruneAction: (action: string) => void;
    saveSourcePolicy: () => void;
    notificationState: NotificationState;
    notificationStatus: string;
    notificationStatusError: boolean;
    quietHours: QuietHours;
    briefingSchedule: BriefingSchedule;
    badgeEnabled: boolean;
    notificationsEnabled: boolean;
    webPushSubscribed: boolean;
    requestNotifications: () => void;
    enableWebPush: () => void;
    disableWebPush: () => void;
    sendTest: () => void;
    refreshNotificationState: () => void;
    setQuietHours: (next: QuietHours) => void;
    setBriefingSchedule: (next: BriefingSchedule) => void;
    setBadgeEnabled: (enabled: boolean) => void;
    setNotificationsEnabled: (enabled: boolean) => void;
    installApp: () => void;
    blockNewsletterSender: (id: string) => void;
}

/**
 * Every rendered settings section, in paint order. Each section is its own
 * class under sections/; FeedsSection lives there too but is deliberately
 * not registered — feed controls moved to the Organize view.
 */
export const SETTINGS_SECTIONS: Array<SettingsSectionBase<PanelHost>> = [
    new AppearanceSection(),
    new ReaderSection(),
    new SharingSection(),
    new WeeklyPicksSection(),
    new UsageSection(),
    new SourcePolicySection(),
    new AdminStorageSection(),
    new AdminJobsSection(),
    new AdminFeedOpsSection(),
    new AdminInterestOpsSection(),
    new AdminSearchOpsSection(),
    new AdminPushOpsSection(),
    new AdminAuditOpsSection(),
    new AdminFlagsOpsSection(),
    new AdminBackupSection(),
    new NotificationsSection(),
    new AboutSection(),
];
