import { closeDb, deleteAccountDb, getActiveAccount, setActiveAccount } from '../../db/db';
import { bustCounts, queryClient } from '../../packages/data/query';
import { removeAccountScopedStorage } from '../../services/account-scope';
import {
    clearAlertSnapshot,
    startAlertNotifications,
    stopAlertNotifications,
} from '../../services/alerts/alert-notifications';
import { clearAppBadge, startAppBadge, stopAppBadge } from '../../services/alerts/app-badge';
import { clearClusterSnapshot, startClusterAlerts, stopClusterAlerts } from '../../services/alerts/cluster-alerts';
import { resetSettingsPushState } from '../../services/alerts/settings-push';
import {
    addAccount,
    currentAccountId,
    currentUsername,
    hasSession,
    listSavedAccounts,
    logout,
    logoutAll,
    type SavedAccount,
    startLogin,
    switchAccount,
} from '../../services/auth';
import {
    startInterestingCountsRefresh,
    stopInterestingCountsRefresh,
} from '../../services/interests/interesting-counts-refresh';
import { forgetLearning } from '../../services/interests/interesting-settings';
import { invalidateTopicSignals } from '../../services/interests/topics/topic-signals';
import { invalidateStarredTitles } from '../../services/interests/interesting-starred';
import { clearToasts, type ToastNotice } from '../../services/platform/toast';
import { clearCatchUpUndo } from '../../services/reading/catch-up';
import { startBackgroundSync, stopBackgroundSync } from '../../services/syncing/background-sync';
import { startForegroundSync, stopForegroundSync, triggerForegroundSync } from '../../services/syncing/foreground-sync';
import { startOutboxSync, stopOutboxSync } from '../../services/syncing/outbox';
import { clearSyncedSettings, pullSettings } from '../../services/syncing/settings-sync';

const TOAST_DURATION_MS = 6000;

export interface AppShellAuthHost {
    authed: boolean;
    username: string | null;
    accounts: SavedAccount[];
    activeAccountId: string | null;
    authError: string;
    localDataClearFailed: boolean;
    toasts: ToastNotice[];
    toastTimers: Map<number, ReturnType<typeof setTimeout>>;
    autoSyncFeedIds: () => string[] | undefined;
}

const LOCAL_CLEAR_FAILED_KEY = 'times-up.local-data-clear-failed';

export function hasPersistentLocalClearFailure(): boolean {
    try {
        return localStorage.getItem(LOCAL_CLEAR_FAILED_KEY) === '1';
    } catch {
        return false;
    }
}

function writeLocalClearFailure(failed: boolean): void {
    try {
        if (failed) localStorage.setItem(LOCAL_CLEAR_FAILED_KEY, '1');
        else localStorage.removeItem(LOCAL_CLEAR_FAILED_KEY);
    } catch {
        // The in-memory flag still blocks sign-in for this page.
    }
}

function stopAccountServices(): void {
    stopInterestingCountsRefresh();
    stopAppBadge();
    stopAlertNotifications();
    stopClusterAlerts();
    clearAlertSnapshot();
    clearClusterSnapshot();
    clearCatchUpUndo();
    void stopBackgroundSync();
    void clearAppBadge();
    stopForegroundSync();
    stopOutboxSync();
}

function startAccountServices(host: AppShellAuthHost): void {
    startInterestingCountsRefresh();
    startAppBadge();
    startAlertNotifications();
    startClusterAlerts();
    void startBackgroundSync(triggerForegroundSync);
    startForegroundSync(host.autoSyncFeedIds);
    startOutboxSync();
}

function clearInMemoryState(): void {
    bustCounts();
    queryClient.clear();
    invalidateStarredTitles();
    invalidateTopicSignals();
    clearToasts();
    resetSettingsPushState();
}

/**
 * Account-transition settings resync (#243): drop the previous account's
 * synced local settings, then pull the now-active account's when signed in.
 * Pull runs after push-state reset (clearInMemoryState), so its
 * push-local-first guard sees a clean slate and cannot push the previous
 * account's settings to the new account.
 */
export function resyncSettingsAfterAccountSwitch(host: AppShellAuthHost): void {
    clearSyncedSettings();
    if (host.authed) void pullSettings();
}

function syncAuthState(host: AppShellAuthHost): void {
    host.authed = hasSession();
    host.username = currentUsername();
    host.accounts = listSavedAccounts();
    host.activeAccountId = currentAccountId();
}

export function onAuthError(host: AppShellAuthHost, e: Event): void {
    const detail = (e as CustomEvent<unknown>).detail;
    host.authError = typeof detail === 'string' && detail ? detail : 'Sign-in failed';
}

export function onAuthChanged(host: AppShellAuthHost): void {
    const nextAccountId = currentAccountId();
    if (getActiveAccount() !== nextAccountId) {
        void closeDb().catch(() => {});
        setActiveAccount(nextAccountId);
        clearInMemoryState();
    }
    syncAuthState(host);
    clearToasts();
    if (host.authed) startAccountServices(host);
    else stopAccountServices();
    resyncSettingsAfterAccountSwitch(host);
}

export function signIn(host: AppShellAuthHost): void {
    if (host.localDataClearFailed) {
        host.authError = 'Close other Times Up tabs and reload before signing in again.';
        return;
    }
    host.authError = '';
    startLogin().catch((err: unknown) => {
        host.authError = err instanceof Error ? err.message : 'Sign-in failed';
    });
}

export function addAnotherAccount(host: AppShellAuthHost): void {
    if (host.localDataClearFailed) {
        host.authError = 'Close other Times Up tabs and reload before signing in again.';
        return;
    }
    host.authError = '';
    addAccount().catch((err: unknown) => {
        host.authError = err instanceof Error ? err.message : 'Could not add account';
    });
}

export async function switchToAccount(host: AppShellAuthHost, accountId: string): Promise<void> {
    if (accountId === host.activeAccountId) return;
    stopAccountServices();
    await closeDb().catch(() => {});
    const next = switchAccount(accountId);
    setActiveAccount(next?.id ?? null);
    clearInMemoryState();
    syncAuthState(host);
    host.authError = '';
    if (host.authed) startAccountServices(host);
    resyncSettingsAfterAccountSwitch(host);
}

export function signOut(host: AppShellAuthHost): void {
    const removed = currentAccountId();
    stopAccountServices();
    void (async () => {
        await closeDb().catch(() => {});
        const result = await logout();
        if (removed) {
            await deleteAccountDb(removed).catch(() => {});
            removeAccountScopedStorage(removed);
        }
        if (result.next) {
            setActiveAccount(result.next.id);
            clearInMemoryState();
            syncAuthState(host);
            host.authError = result.ended
                ? ''
                : 'Signed out on this device, but the identity service did not confirm it.';
            startAccountServices(host);
            resyncSettingsAfterAccountSwitch(host);
            return;
        }
        clearInMemoryState();
        writeLocalClearFailure(false);
        syncAuthState(host);
        resyncSettingsAfterAccountSwitch(host);
        host.localDataClearFailed = false;
        document.title = 'Times Up';
        void clearAppBadge();
        host.authError = result.ended
            ? ''
            : 'Signed out on this device, but the identity service did not confirm it. Reload before signing in again.';
    })().catch(() => {
        host.authError = 'Signed out on this device, but some local data could not be cleared.';
        writeLocalClearFailure(true);
        host.localDataClearFailed = true;
        host.authed = false;
        host.username = null;
    });
}

export function signOutAll(host: AppShellAuthHost): void {
    const accounts = listSavedAccounts();
    stopAccountServices();
    void (async () => {
        await closeDb().catch(() => {});
        const ended = await logoutAll();
        for (const account of accounts) {
            await deleteAccountDb(account.id).catch(() => {});
            removeAccountScopedStorage(account.id);
        }
        forgetLearning();
        clearInMemoryState();
        writeLocalClearFailure(false);
        syncAuthState(host);
        resyncSettingsAfterAccountSwitch(host);
        host.localDataClearFailed = false;
        document.title = 'Times Up';
        void clearAppBadge();
        host.authError = ended
            ? ''
            : 'Signed out on this device, but the identity service did not confirm it. Reload before signing in again.';
    })().catch(() => {
        host.authError = 'Signed out on this device, but some local data could not be cleared.';
        writeLocalClearFailure(true);
        host.localDataClearFailed = true;
        host.authed = false;
        host.username = null;
    });
}

export async function recoverLocalDataClear(host: AppShellAuthHost): Promise<void> {
    if (!hasPersistentLocalClearFailure()) return;
    try {
        const accountId = currentAccountId();
        if (accountId) await deleteAccountDb(accountId);
        writeLocalClearFailure(false);
        host.localDataClearFailed = false;
        host.authError = '';
    } catch {
        host.localDataClearFailed = true;
        host.authError = 'Close other Times Up tabs and reload before signing in again.';
    }
}

export function syncToastTimers(host: AppShellAuthHost, dismissToast: (id: number) => void): void {
    for (const [id, timer] of host.toastTimers) {
        if (!host.toasts.some((notice) => notice.id === id)) {
            clearTimeout(timer);
            host.toastTimers.delete(id);
        }
    }
    for (const notice of host.toasts) {
        if (host.toastTimers.has(notice.id)) continue;
        const id = notice.id;
        host.toastTimers.set(
            id,
            setTimeout(() => {
                host.toastTimers.delete(id);
                dismissToast(id);
            }, TOAST_DURATION_MS),
        );
    }
}
