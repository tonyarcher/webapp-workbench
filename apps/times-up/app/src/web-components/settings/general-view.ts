import { type ReaderMode, selectReaderMode } from '../../services/reading/reader-mode';
import { ConnectorsPanel } from './connectors';
import { applyThemeClick } from './dom';
import {
    exportAdminAudit as exportAdminAuditHost,
    loadAdminAuditOps as loadAdminAuditOpsHost,
} from './forms/admin/settings-section-admin-audit-ops';
import {
    applyAdminFlag as applyAdminFlagHost,
    loadAdminFlagsOps as loadAdminFlagsOpsHost,
    previewAdminFlag as previewAdminFlagHost,
    revertAdminFlag as revertAdminFlagHost,
} from './forms/admin/settings-section-admin-flags-ops';
import {
    cancelInterestBatch as cancelInterestBatchHost,
    loadAdminInterestOps as loadAdminInterestOpsHost,
    rebuildInterestPromotion as rebuildInterestPromotionHost,
    setInterestBatchPaused as setInterestBatchPausedHost,
    setInterestResolverPaused as setInterestResolverPausedHost,
} from './forms/admin/settings-section-admin-interest-ops';
import {
    loadAdminPushOps as loadAdminPushOpsHost,
    sendPushTest as sendPushTestHost,
} from './forms/admin/settings-section-admin-push-ops';
import { loadAdminSearchOps as loadAdminSearchOpsHost } from './forms/admin/settings-section-admin-search-ops';
import {
    loadAdminBackup as loadAdminBackupHost,
    recordBackupObservation as recordBackupObservationHost,
    runBackupDrill as runBackupDrillHost,
    setChecklistStep as setChecklistStepHost,
} from './forms/settings-section-admin-backup';
import {
    acceptFeedMoved as acceptFeedMovedHost,
    applyFeedBulkRemove as applyFeedBulkRemoveHost,
    loadAdminFeedOps as loadAdminFeedOpsHost,
    previewFeedBulkRemove as previewFeedBulkRemoveHost,
    refetchFeed as refetchFeedHost,
    setFeedPaused as setFeedPausedHost,
    skipFeedMoved as skipFeedMovedHost,
} from './forms/settings-section-admin-feed-ops';
import {
    loadAdminJobs as loadAdminJobsHost,
    runJobNow as runJobNowHost,
    setJobPaused as setJobPausedHost,
} from './forms/settings-section-admin-jobs';
import { setUsageEnabledImpl } from './notifications';
import {
    applyPruneAction as applyPruneActionHost,
    loadAdminStorage as loadAdminStorageHost,
    previewPruneAction as previewPruneActionHost,
} from './sections/settings-section-admin-storage';
import {
    loadSourcePolicy as loadSourcePolicyHost,
    saveSourcePolicy as saveSourcePolicyHost,
} from './sections/settings-section-source-policy';
import {
    disableWeeklyPicks as disableWeeklyPicksHost,
    enableWeeklyPicks as enableWeeklyPicksHost,
    loadWeeklyPicks as loadWeeklyPicksHost,
    regenerateWeeklyPicks as regenerateWeeklyPicksHost,
} from './sections/settings-section-weekly-picks';

/**
 * The General tab element: the leaf of the settings inheritance chain
 * (base -> notifications -> feeds -> discovery -> connectors -> here).
 * Each layer owns its delegates in its own file, so a concern can move
 * to another panel by moving its file and re-parenting the class.
 * Sections render from the registry in sections.ts; this class only
 * adds the appearance/usage toggles and the weekly-picks, source-policy,
 * and admin-storage section delegates.
 */
export class GeneralView extends ConnectorsPanel {
    setReaderMode = (mode: ReaderMode): void => selectReaderMode(this, mode);

    onThemeClick = (event: Event): void => applyThemeClick(this, event);

    toggleHistory = (): void => {
        this.showHistory = !this.showHistory;
    };

    setUsageEnabled = (enabled: boolean): void => setUsageEnabledImpl(this, enabled);

    loadWeeklyPicks = (): void => void loadWeeklyPicksHost(this);
    enableWeeklyPicks = (): void => void enableWeeklyPicksHost(this);
    disableWeeklyPicks = (): void => void disableWeeklyPicksHost(this);
    regenerateWeeklyPicks = (): void => void regenerateWeeklyPicksHost(this);
    loadSourcePolicy = (): void => void loadSourcePolicyHost(this);
    saveSourcePolicy = (): void => void saveSourcePolicyHost(this);
    loadAdminStorage = (): void => void loadAdminStorageHost(this);
    loadAdminJobs = (): void => void loadAdminJobsHost(this);
    loadAdminFeedOps = (): void => void loadAdminFeedOpsHost(this);
    setFeedPaused = (feedId: string, paused: boolean): void => void setFeedPausedHost(this, feedId, paused);
    refetchFeed = (feedId: string): void => void refetchFeedHost(this, feedId);
    acceptFeedMoved = (feedId: string): void => void acceptFeedMovedHost(this, feedId);
    skipFeedMoved = (feedId: string): void => void skipFeedMovedHost(this, feedId);
    previewFeedBulkRemove = (): void => void previewFeedBulkRemoveHost(this);
    applyFeedBulkRemove = (): void => void applyFeedBulkRemoveHost(this);
    loadAdminPushOps = (): void => void loadAdminPushOpsHost(this);
    loadAdminFlagsOps = (): void => void loadAdminFlagsOpsHost(this);
    previewAdminFlag = (key: string): void => void previewAdminFlagHost(this, key);
    applyAdminFlag = (key: string): void => void applyAdminFlagHost(this, key);
    revertAdminFlag = (key: string): void => void revertAdminFlagHost(this, key);
    loadAdminAuditOps = (): void => void loadAdminAuditOpsHost(this);
    exportAdminAudit = (format: string): void => void exportAdminAuditHost(this, format);
    sendPushTest = (): void => void sendPushTestHost(this);
    loadAdminSearchOps = (): void => void loadAdminSearchOpsHost(this);
    loadAdminInterestOps = (): void => void loadAdminInterestOpsHost(this);
    setInterestBatchPaused = (batchId: string, paused: boolean): void =>
        void setInterestBatchPausedHost(this, batchId, paused);
    cancelInterestBatch = (batchId: string): void => void cancelInterestBatchHost(this, batchId);
    setInterestResolverPaused = (paused: boolean): void => void setInterestResolverPausedHost(this, paused);
    rebuildInterestPromotion = (): void => void rebuildInterestPromotionHost(this);
    loadAdminBackup = (): void => void loadAdminBackupHost(this);
    recordBackupObservation = (durationMinutes: number, ageMinutes: number): void =>
        void recordBackupObservationHost(this, durationMinutes, ageMinutes);
    runBackupDrill = (): void => void runBackupDrillHost(this);
    setChecklistStep = (step: string, done: boolean): void => void setChecklistStepHost(this, step, done);
    setJobPaused = (jobId: string, paused: boolean): void => void setJobPausedHost(this, jobId, paused);
    runJobNow = (jobId: string): void => void runJobNowHost(this, jobId);
    previewPruneAction = (action: string): void => void previewPruneActionHost(this, action);
    applyPruneAction = (action: string): void => void applyPruneActionHost(this, action);
}

customElements.define('general-view', GeneralView);

declare global {
    interface HTMLElementTagNameMap {
        'general-view': GeneralView;
    }
}
