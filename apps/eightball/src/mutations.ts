import { deleteAuth, putAuth, getAuth } from './db/auth';
import {
    clearOAuthCallback,
    clearOAuthError,
    clearPendingOAuthLogin,
    deleteOAuthApp,
    getOAuthApp,
    loadOAuthCallback,
    loadPendingOAuthLogin,
    putOAuthApp,
    saveOAuthError,
    savePendingOAuthLogin,
} from './db/oauth';
import { beginMastodonOAuth, completeMastodonOAuth, oauthDenialMessage, revokeMastodonToken } from 'fediverse-client';
import {
    fetchSyncedSettings,
    hasSettingsSync,
    probeCompanion,
    putSyncedSettings,
    sanitizeWireSources,
} from './services/workbench/companion';
import type { CompanionDeps } from './services/workbench/companion';
import { appConfig } from './services/workbench/config';
import { probeInstanceSite } from './services/probe';
import { normalizeInstanceUrl } from './services/lemmy';
import { applyTheme } from './services/theme/theme';
import {
    browserWorkbenchDeps,
    getWorkbenchAccessToken,
    hasWorkbenchSession,
} from './services/workbench/workbench-auth';

const MASTODON_APP_NAME = 'Eightball';
const MASTODON_APP_WEBSITE = 'https://github.com/tonyarcher/webapp-workbench';
import type { StoredAuthSession } from './db/auth';
import { deleteServer, getServer, listServers, putServer } from './db/servers';
import { loadSettings, saveSettings } from './db/settings';
import { clearCommunitiesCache, clearPostsCache } from './db/posts-cache';
import { authKey, authSessionsKey, queryClient, serversKey, settingsKey } from './query/query';
import { DEFAULT_SETTINGS } from './types';
import type {
    AuthSession,
    CommunitySort,
    FeedType,
    InstanceCapabilities,
    NsfwFilter,
    PostFeedType,
    PostSort,
    ServerRecord,
    Settings,
    Software,
    ThemeSetting,
    ViewMode,
    WireWeights,
} from './types';

// ---- companion settings sync (S7 settings-sync slice) ----
// Bolt-on only: when there is no workbench session, no companion, or no
// settings-sync feature, every local behavior below is exactly as before.

export type CompanionSyncState = 'off' | 'signed-out' | 'on';

let companionState: CompanionSyncState = 'off';
let settingsPushTimer: ReturnType<typeof setTimeout> | null = null;

const SETTINGS_PUSH_DEBOUNCE_MS = 800;

/**
 * Current companion sync mode for the settings UI. An in-session workbench
 * sign-out downgrades 'on' to 'signed-out' on read (pushes already no-op
 * without a token); sign-in always reloads through the OAuth redirect, so
 * boot negotiation re-runs on return.
 */
export function companionSyncState(): CompanionSyncState {
    if (companionState === 'on' && !hasWorkbenchSession(browserWorkbenchDeps())) return 'signed-out';
    return companionState;
}

function companionDeps(): CompanionDeps {
    const base = appConfig().apiBase || (typeof location === 'undefined' ? '' : `${location.origin}/eightball/api`);
    const deps: CompanionDeps = { base };
    return deps;
}

async function pushSettingsNow(): Promise<void> {
    if (companionState !== 'on') return;
    const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
    if (!token) return;
    const current = queryClient.getQueryData<Settings>(settingsKey) ?? (await loadSettings().catch(() => null));
    if (!current) return;
    await putSyncedSettings(companionDeps(), token, current);
}

function scheduleSettingsPush(): void {
    if (companionState !== 'on') return;
    if (settingsPushTimer) clearTimeout(settingsPushTimer);
    settingsPushTimer = setTimeout(() => {
        settingsPushTimer = null;
        void pushSettingsNow().catch((error) => console.error('settings sync push failed', error));
    }, SETTINGS_PUSH_DEBOUNCE_MS);
}

/**
 * Boot-time sync: probe the companion, and when signed in with the
 * settings-sync feature present, pull the account document (server wins on
 * boot) over local settings. Never throws; local settings stay untouched on
 * any failure. Returns true when the companion negotiated sync.
 */
export async function syncSettingsFromCompanion(): Promise<boolean> {
    try {
        const deps = companionDeps();
        if (!deps.base) return false;
        const probe = await probeCompanion(deps);
        if (!hasSettingsSync(probe)) {
            companionState = 'off';
            return false;
        }
        const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
        if (!token) {
            companionState = 'signed-out';
            return true;
        }
        const remote = await fetchSyncedSettings(deps, token);
        if (remote) {
            // Compare against stored settings (the query cache is empty at
            // boot), then apply WITHOUT patchSettings: the remote document
            // must never echo back as a push. An instance change still gets
            // the normal switch cleanup (feed queries + idb caches dropped).
            const before = queryClient.getQueryData<Settings>(settingsKey) ?? (await loadSettings().catch(() => null));
            await saveSettings(remote).catch((error) => console.error('synced settings save failed', error));
            queryClient.setQueryData<Settings>(settingsKey, remote);
            applyTheme(remote.theme);
            if (before && before.instance !== remote.instance) dropFeedState();
        }
        companionState = 'on';
        return true;
    } catch (error) {
        console.error('settings sync failed', error);
        companionState = 'off';
        return false;
    }
}

function patchSettings(patch: Partial<Settings>): void {
    void saveSettings(patch).catch((error) => console.error('saveSettings failed', error));
    queryClient.setQueryData<Settings>(settingsKey, (old) => (old ? { ...old, ...patch } : undefined));
    scheduleSettingsPush();
}

/** Drops every non-settings, non-auth query and wipes the idb post/community caches. */
export function setInstance(instance: string): void {
    patchSettings({ instance });
    queryClient.clear();
    void clearPostsCache().catch(() => {});
    void clearCommunitiesCache().catch(() => {});
}

/** Drops feed queries and caches (auth sessions for other instances are kept). */
function dropFeedState(): void {
    // Feed cache resets must not wipe the login indicator that login/logout
    // patch immediately afterwards.
    const sessions = queryClient.getQueryData(authSessionsKey);
    queryClient.clear();
    if (sessions !== undefined) queryClient.setQueryData(authSessionsKey, sessions);
    void clearPostsCache().catch(() => {});
    void clearCommunitiesCache().catch(() => {});
}

/** Keeps the switcher's login dots truthful without waiting for the async idb write. */
function patchAuthSessions(host: string, session: AuthSession | null): void {
    queryClient.setQueryData<StoredAuthSession[]>(authSessionsKey, (old) => {
        const list = old ? old.filter((entry) => entry.host !== host) : [];
        return session ? [...list, { host, jwt: session.jwt, username: session.username }] : list;
    });
}

/** Persists a login session and drops every cached/queried feed so it refetches under the account. */
export function login(instance: string, session: AuthSession): void {
    void putAuth(instance, session).catch((error) => console.error('putAuth failed', error));
    dropFeedState();
    queryClient.setQueryData<AuthSession | null>(authKey(instance), session);
    patchAuthSessions(instance, session);
}

/**
 * Starts a Mastodon OAuth sign-in for one instance: registers the app once
 * (cached beside the sessions), records the pending round trip, and
 * returns the authorize URL the caller opens. No password is involved.
 */
export async function beginMastodonLogin(instance: string, redirectUri: string): Promise<string> {
    const cached = await getOAuthApp(instance).catch(() => null);
    const begun = await beginMastodonOAuth(instance, redirectUri, MASTODON_APP_NAME, MASTODON_APP_WEBSITE, cached);
    if (!cached) {
        // Persist before redirecting: without the stored registration the
        // callback cannot exchange the code, so a write failure must stop
        // the sign-in here instead of stranding the user after consent.
        await putOAuthApp(begun.registration);
    }
    savePendingOAuthLogin({ instance, state: begun.state, redirectUri });
    clearOAuthError();
    return begun.authorizeUrl;
}

/**
 * Completes a Mastodon OAuth callback recorded by oauth-callback.html.
 * Returns true when a pending sign-in was consumed (success or handled
 * error); false when no callback is waiting. On any failure no session
 * is saved and the reason is kept for the account button to show.
 */
export async function completeMastodonCallback(): Promise<boolean> {
    const callback = loadOAuthCallback();
    if (!callback) return false;
    clearOAuthCallback();
    const pending = loadPendingOAuthLogin();
    clearPendingOAuthLogin();
    if (!pending) {
        saveOAuthError(
            'Sign-in could not be completed: no pending sign-in was found in this tab. Try signing in again.',
        );
        return true;
    }
    if (callback.error) {
        saveOAuthError(oauthDenialMessage(pending.instance, callback.error));
        return true;
    }
    if (!callback.code || !callback.state || callback.state !== pending.state) {
        saveOAuthError(
            `Sign-in on ${pending.instance} could not be verified. No session was saved — try signing in again.`,
        );
        return true;
    }
    try {
        const registration = await getOAuthApp(pending.instance);
        if (!registration) throw new Error(`No OAuth app registration is stored for ${pending.instance}.`);
        const mastodonSession = await completeMastodonOAuth(registration, callback.code);
        const session: AuthSession = { jwt: mastodonSession.accessToken, username: mastodonSession.username };
        login(pending.instance, session);
    } catch (error) {
        saveOAuthError(error instanceof Error ? error.message : String(error));
    }
    return true;
}

/** Revokes a Mastodon token server-side when supported; always best-effort. */
async function revokeMastodonSession(instance: string): Promise<void> {
    try {
        const server = await getServer(instance).catch(() => undefined);
        if (server?.software !== 'mastodon') return;
        const [registration, session] = await Promise.all([getOAuthApp(instance), getAuth(instance)]);
        if (!registration || !session) return;
        await revokeMastodonToken(registration, session.jwt);
    } catch {
        // Revocation is best-effort: some instances do not support it, and
        // the local copy is deleted regardless.
    }
}
/** Removes the session; resets logged-in-only feed types back to All. */
export async function logout(instance: string): Promise<void> {
    await revokeMastodonSession(instance);
    void deleteAuth(instance).catch((error) => console.error('deleteAuth failed', error));
    dropFeedState();
    queryClient.setQueryData<AuthSession | null>(authKey(instance), null);
    patchAuthSessions(instance, null);
    // read from idb so the reset survives a missing/evicted settings query
    try {
        const stored = await loadSettings();
        const patch: Partial<Settings> = {};
        if (stored.feedType !== 'All' && stored.feedType !== 'Local') patch.feedType = 'All';
        if (stored.communityType !== 'All' && stored.communityType !== 'Local') patch.communityType = 'All';
        if (Object.keys(patch).length) patchSettings(patch);
    } catch (error) {
        console.error('logout settings reset failed', error);
    }
}

export function setFeedType(feedType: PostFeedType): void {
    patchSettings({ feedType });
}

export function setCommunityType(communityType: FeedType): void {
    patchSettings({ communityType });
}

export function setPostSort(postSort: PostSort): void {
    patchSettings({ postSort });
}

export function setCommunitySort(communitySort: CommunitySort): void {
    patchSettings({ communitySort });
}

export function setNsfwFilter(nsfwFilter: NsfwFilter): void {
    patchSettings({ nsfwFilter });
}

export function setWireWeights(wireWeights: WireWeights): void {
    patchSettings({ wireWeights });
}

export function setTheme(theme: ThemeSetting): void {
    applyTheme(theme);
    patchSettings({ theme });
}

export function setViewMode(viewMode: ViewMode): void {
    patchSettings({ viewMode });
}

export async function clearCaches(): Promise<void> {
    await clearPostsCache();
    await clearCommunitiesCache();
    queryClient.clear();
}

// ---- servers ----

/**
 * Upserts a server the user connected to (keeps the original addedAt, bumps
 * lastUsedAt) and refreshes the servers query. The app auto-remembers every
 * validated server so the switcher reflects "servers I've used".
 */
export async function rememberServer(
    host: string,
    name: string,
    software: Software,
    capabilities?: InstanceCapabilities,
): Promise<void> {
    const now = Date.now();
    const existing = await getServer(host).catch(() => undefined);
    const record: ServerRecord = {
        host,
        name,
        software,
        addedAt: existing?.addedAt ?? now,
        lastUsedAt: now,
    };
    const knownCapabilities = capabilities ?? existing?.capabilities;
    if (knownCapabilities) record.capabilities = knownCapabilities;
    await putServer(record);
    queryClient.setQueryData<ServerRecord[]>(serversKey, (old) => {
        const list = old ? old.filter((server) => server.host !== host) : [];
        return [...list, record].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
    });
}

/** Switches to a known server: bumps its last-used time and activates it. */
export function activateServer(server: ServerRecord): void {
    void rememberServer(server.host, server.name, server.software, server.capabilities).catch((error) =>
        console.error('rememberServer failed', error),
    );
    setInstance(server.host);
}

/** Removes a server and its saved login; switches the app away if it was active. */
export async function removeServer(host: string): Promise<void> {
    await deleteServer(host);
    await deleteAuth(host);
    await deleteOAuthApp(host).catch(() => {});
    // Read settings before clearing the cache: the removed host must be
    // dropped from wireSources in both IndexedDB and the restored cache,
    // including the implicit active-instance default.
    const settings = queryClient.getQueryData<Settings>(settingsKey) ?? (await loadSettings().catch(() => null));
    const storedSources = sanitizeWireSources(settings?.wireSources ?? []);
    const seededSources =
        storedSources.length > 0 ? storedSources : sanitizeWireSources(settings?.instance ? [settings.instance] : []);
    const remainingSources = sanitizeWireSources(seededSources.filter((entry) => entry !== host));
    queryClient.clear();
    const restored: Settings | null = settings ? { ...settings, wireSources: remainingSources } : null;
    if (restored) queryClient.setQueryData<Settings>(settingsKey, restored);
    queryClient.setQueryData<ServerRecord[]>(serversKey, (old) =>
        old ? old.filter((server) => server.host !== host) : old,
    );
    patchAuthSessions(host, null);
    if (seededSources.includes(host)) {
        await saveSettings({ wireSources: remainingSources }).catch((error) =>
            console.error('saveSettings failed', error),
        );
        scheduleSettingsPush();
    }
    if (settings?.instance !== host) return;
    const remaining = await listServers();
    if (remaining.length) {
        const next = remaining.reduce((a, b) => (b.lastUsedAt > a.lastUsedAt ? b : a));
        activateServer(next);
    } else {
        setInstance(DEFAULT_SETTINGS.instance);
    }
}

/** Persists the unified Sloup source list, hydrating settings from IDB on a cold cache. */
export async function setWireSources(hosts: string[]): Promise<void> {
    const wireSources = sanitizeWireSources(hosts);
    const cached = queryClient.getQueryData<Settings>(settingsKey);
    const current = cached ?? (await loadSettings().catch(() => null)) ?? DEFAULT_SETTINGS;
    queryClient.setQueryData<Settings>(settingsKey, { ...current, wireSources });
    await saveSettings({ wireSources }).catch((error) => console.error('saveSettings failed', error));
    scheduleSettingsPush();
}

/**
 * Toggles one host in the unified Sloup stream. Reads the settings document
 * from cache or IndexedDB before mutating so a cold cache cannot clobber
 * existing selections, and returns the resulting list.
 */
export async function toggleWireSource(host: string): Promise<string[]> {
    const normalized = host.trim().toLowerCase();
    const cached = queryClient.getQueryData<Settings>(settingsKey);
    const storedSettings = cached ?? (await loadSettings().catch(() => null));
    const fallback = storedSettings?.instance ? [storedSettings.instance] : [];
    const stored = sanitizeWireSources(storedSettings?.wireSources ?? []);
    const current = stored.length > 0 ? stored : fallback;
    const raw = current.includes(normalized) ? current.filter((h) => h !== normalized) : [...current, normalized];
    const next = sanitizeWireSources(raw);
    await setWireSources(next);
    return next;
}
/**
 * Connects a new fediverse server from the Accounts page: probes it, saves the
 * server record, and adds it to the Sloup source list so it appears in one
 * step. Sign-in follows in that row (Mastodon OAuth or Lemmy/PieFed password).
 */
export async function connectAccount(input: string): Promise<ServerRecord> {
    const host = normalizeInstanceUrl(input);
    if (!host) throw new Error('That does not look like a valid instance URL.');
    const { site, software, capabilities } = await probeInstanceSite(host);
    await rememberServer(host, site.name || host, software, capabilities);
    const cached = queryClient.getQueryData<Settings>(settingsKey);
    const current = cached ?? (await loadSettings().catch(() => null)) ?? DEFAULT_SETTINGS;
    const stored = sanitizeWireSources(current.wireSources ?? []);
    const selected = stored.length > 0 ? stored : sanitizeWireSources(current.instance ? [current.instance] : []);
    if (!selected.includes(host)) await setWireSources([...selected, host]);
    const record = await getServer(host);
    if (!record) throw new Error('Could not save ' + host);
    return record;
}
