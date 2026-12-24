import { QueryClient, QueryObserver, type QueryObserverResult } from '@tanstack/query-core';
import { getDb, getSavedArticles } from '../../db/db';
import { authEpoch } from '../../services/auth';
import type { Article, Feed, Folder, SavedArticleSnapshot, SavedSearch } from '../core/types';
import { articlesApi, homeApi, libraryApi } from '../../services/api';
import type { HomeRequest, HomeResponse } from '../../services/api';
import { savedApi } from '../../services/api';
import { alertsApi } from '../../services/api/system/api-alerts';
import { clustersApi } from '../../services/api/discover/api-clusters';
import { pruneSettingsAgainstLibrary } from '../../services/syncing/settings/settings-prune-sync';

const FIVE_MINUTES_MS = 300_000;
const TWO_MINUTES_MS = 120_000;

export interface ReactiveController {
    hostConnected?(): void;
    hostDisconnected?(): void;
    hostUpdate?(): void;
    hostUpdated?(): void;
}

export interface ReactiveControllerHost {
    addController(controller: ReactiveController): void;
    removeController(controller: ReactiveController): void;
    requestUpdate(): void;
    readonly updateComplete: Promise<boolean>;
}

export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: FIVE_MINUTES_MS,
            gcTime: FIVE_MINUTES_MS,
            // No refetch on focus: switching windows or devtools panes used
            // to re-fire every active query and look like constant polling.
            // Freshness comes from explicit invalidations and the manual
            // Refresh buttons. Background refetch intervals were removed:
            // on a 60s cadence they re-rendered scrolling lists and flickered
            // images while the reader was simply scrolling.
            refetchOnWindowFocus: false,
            retry: 1,
        },
    },
});

export const libraryKey = ['library'] as const;
export const savedArticlesKey = ['saved-articles'] as const;
export function boardsKey() {
    return ['boards'] as const;
}
export function boardEntriesKey(boardId: string, q?: string) {
    return ['board-entries', boardId, q ?? ''] as const;
}
export function invalidateBoards() {
    return queryClient.invalidateQueries({ queryKey: boardsKey() });
}
export function invalidateBoard(boardId: string) {
    return queryClient.invalidateQueries({ queryKey: ['board-entries', boardId] });
}
export type LibraryData = { folders: Folder[]; feeds: Feed[]; savedSearches: SavedSearch[] };

export function mergeSavedArticles(
    server: SavedArticleSnapshot[],
    local: SavedArticleSnapshot[],
): SavedArticleSnapshot[] {
    const localOnly = local.filter((item) => !item.articleId);
    return [...server, ...localOnly].sort((a, b) => b.savedAt - a.savedAt);
}

export async function fetchSavedArticlesList(epoch: number = authEpoch()): Promise<SavedArticleSnapshot[]> {
    try {
        const items = await savedApi.list();
        if (epoch !== authEpoch()) return [];
        const db = await getDb();
        const tx = db.transaction('saved', 'readwrite');
        const local = await tx.store.getAll();
        const merged = mergeSavedArticles(items, local);
        await tx.store.clear();
        for (const item of merged) await tx.store.put(item);
        await tx.done;
        return merged;
    } catch {
        if (epoch !== authEpoch()) return [];
        return getSavedArticles();
    }
}

export function invalidateSavedArticles() {
    return queryClient.invalidateQueries({ queryKey: savedArticlesKey });
}

/** Tab title with the unread count: "(176) Times Up". Zero means just the name. */
export function unreadTitle(totalUnread: number): string {
    return totalUnread > 0 ? `(${totalUnread}) Times Up` : 'Times Up';
}

/**
 * Badges tolerate staleness (the counts aggregate scans the articles table),
 * so background refetches reuse counts younger than this. Mutations that
 * change read state call bustCounts() first so the next refetch is exact.
 */
export const COUNTS_STALE_MS = TWO_MINUTES_MS;
let lastCountsAt = 0;
let fetchSeq = 0;
let countsChangingUntil = 0;
let forceFullLibrary = false;

export function bustCounts(): void {
    lastCountsAt = 0;
    fetchSeq += 1;
}

/** Force the next library fetch to reload folders and feed metadata, not only counts. */
export function markLibraryStructureChanged(): void {
    forceFullLibrary = true;
}

/**
 * A sync only queues feeds; the poller ingests them afterwards, so counts read
 * at /sync time predate the articles the refresh is about to produce. Read
 * counts on every library refetch for one stale window instead of re-arming
 * the throttle: the 60s interval then picks up the new badges within a minute
 * of ingestion, rather than leaving them at the pre-refresh value for five.
 */
export function markCountsChanging(): void {
    countsChangingUntil = Date.now() + COUNTS_STALE_MS;
}

function countsDue(): boolean {
    return Date.now() < countsChangingUntil || Date.now() - lastCountsAt >= COUNTS_STALE_MS;
}

const cachedLibrary = () => queryClient.getQueryData(libraryKey) as LibraryData | undefined;

/**
 * Library fetch in three stages so the sidebar paints progressively: folders
 * first, feed names next (keeping previously seen badge counts so the 60s
 * refetch does not flash badges to zero), unread badges merged after.
 * Contract: a stage that fails resolves with whatever painted so far, except
 * when no feeds have painted yet — then it rejects so the Retry banner
 * appears. Once a non-empty feed list has painted, later failures resolve
 * with it. Overlapping fetches resolve last-starter-wins: a superseded
 * response paints nothing.
 *
 * After the first load, automatic refetches refresh counts only. Folder/feed
 * metadata is stable and refetching it repaints the list (and flashes images),
 * so a full folders+feeds reload happens only on structural invalidations.
 */
export async function fetchLibrary(): Promise<LibraryData> {
    const library = await fetchLibraryData();
    pruneSettingsAgainstLibrary(library);
    return library;
}

async function fetchLibraryData(): Promise<LibraryData> {
    const prev = cachedLibrary();
    const prevUnread = new Map((prev?.feeds ?? []).map((f) => [f.id, f.unread] as const));
    const prevSavedUnread = new Map((prev?.savedSearches ?? []).map((s) => [s.id, s.unread] as const));
    // Last starter wins: a newer fetch or a mark (via bustCounts) supersedes
    // this one, so a late response can neither overwrite fresher badges nor
    // re-arm the counts throttle.
    const mySeq = ++fetchSeq;
    const ctx: FetchCtx = { prev, prevUnread, prevSavedUnread, superseded: () => mySeq !== fetchSeq };
    const full = forceFullLibrary || !prev?.feeds?.length;
    if (full) forceFullLibrary = false;
    if (!full) {
        if (!countsDue()) return prev as LibraryData;
        return fetchCountsStage(ctx, prev.folders, prev);
    }
    const first = await fetchFoldersStage(ctx);
    if ('reuse' in first) return first.reuse;
    const paintedFolders: LibraryData = {
        folders: first.folders,
        feeds: prev?.feeds ?? [],
        savedSearches: first.savedSearches.map((s) => ({ ...s, unread: prevSavedUnread.get(s.id) ?? 0 })),
    };
    if (ctx.superseded()) return cachedLibrary() ?? paintedFolders;
    queryClient.setQueryData(libraryKey, paintedFolders);
    return fetchFeedsStage(ctx, first.folders, paintedFolders);
}

interface FetchCtx {
    prev: LibraryData | undefined;
    prevUnread: Map<string, number>;
    prevSavedUnread: Map<string, number>;
    superseded: () => boolean;
}

async function fetchFoldersStage(
    ctx: FetchCtx,
): Promise<{ folders: Folder[]; savedSearches: SavedSearch[] } | { reuse: LibraryData }> {
    try {
        const res = await libraryApi.folders();
        return { folders: res.folders, savedSearches: res.savedSearches ?? [] };
    } catch (err) {
        if (!ctx.prev) throw err;
        return { reuse: ctx.prev };
    }
}

async function fetchFeedsStage(ctx: FetchCtx, folders: Folder[], paintedFolders: LibraryData): Promise<LibraryData> {
    const hadFeeds = (ctx.prev?.feeds.length ?? 0) > 0;
    try {
        const { feeds } = await libraryApi.feeds();
        if (ctx.superseded()) return cachedLibrary() ?? paintedFolders;
        const paintedFeeds: LibraryData = {
            folders,
            feeds: feeds.map((f) => ({ ...f, unread: ctx.prevUnread.get(f.id) ?? 0 })),
            savedSearches: paintedFolders.savedSearches,
        };
        queryClient.setQueryData(libraryKey, paintedFeeds);
        if (!countsDue()) return paintedFeeds;
        return fetchCountsStage(ctx, folders, paintedFeeds);
    } catch (err) {
        if (!hadFeeds) throw err;
        return paintedFolders;
    }
}

async function fetchCountsStage(ctx: FetchCtx, folders: Folder[], paintedFeeds: LibraryData): Promise<LibraryData> {
    try {
        const { counts, savedSearchCounts } = await libraryApi.counts();
        if (ctx.superseded()) return cachedLibrary() ?? paintedFeeds;
        lastCountsAt = Date.now();
        const merged: LibraryData = {
            folders,
            feeds: paintedFeeds.feeds.map((f) => ({ ...f, unread: counts[f.id] ?? 0 })),
            savedSearches: paintedFeeds.savedSearches.map((s) => ({
                ...s,
                unread: savedSearchCounts?.[s.id] ?? 0,
            })),
        };
        queryClient.setQueryData(libraryKey, merged);
        return merged;
    } catch {
        return paintedFeeds;
    }
}

export function articlesKey(params: {
    feedId?: string;
    unreadOnly?: boolean;
    sort?: 'hot' | 'newest' | 'oldest';
    cursor?: string;
}) {
    return ['articles', params] as const;
}

export function frontPageKey(params: { since?: number; unreadOnly?: boolean; limit?: number; edition?: string }) {
    return ['front-page', params] as const;
}

export function promotedLaneKey() {
    return ['interests', 'lane'] as const;
}

/** One aggregate home request. The key is the whole request body, so a mode,
 *  strictness or word-map change is a different cache entry. */
export function homeKey(body: HomeRequest) {
    return ['home', body] as const;
}

export function fetchHome(body: HomeRequest) {
    return queryClient.fetchQuery({ queryKey: homeKey(body), queryFn: () => homeApi.sections(body) });
}

export function invalidateHome() {
    return queryClient.invalidateQueries({ queryKey: ['home'] });
}

/**
 * One article page. The key carries every parameter the request closes over,
 * so a view switch back to the same feed/folder/sort/cursor reuses the page
 * instead of re-running the fan-out. Keys live under 'articles' so the read
 * mutations' invalidateArticles() drops them with the rest.
 */
export interface ArticlePageQuery {
    scope?: string | undefined;
    unreadOnly?: boolean | undefined;
    sort?: 'hot' | 'newest' | 'oldest' | 'need' | undefined;
    limit?: number | undefined;
    cursor?: string | undefined;
    since?: number | undefined;
    q?: string | undefined;
}

export function articlePageKey(params: ArticlePageQuery) {
    return ['articles', 'page', params] as const;
}

export function fetchArticlePage(params: ArticlePageQuery) {
    return queryClient.fetchQuery({
        queryKey: articlePageKey(params),
        queryFn: () => articlesApi.page(params),
    });
}

/**
 * Shared reads for the clusters and alerts surfaces. The alerts inbox, the
 * brief, the cluster notifier and the article view all ask for the same
 * top-N list; one key means one request per freshness window instead of a
 * duplicate burst per view switch.
 */
export function alertsKey() {
    return ['alerts'] as const;
}

export function clusterTopKey(limit: number) {
    return ['clusters', 'top', limit] as const;
}

export function clusterMembersKey(clusterId: string) {
    return ['clusters', 'members', clusterId] as const;
}

export function fetchAlerts() {
    return queryClient.fetchQuery({ queryKey: alertsKey(), queryFn: () => alertsApi.alerts() });
}

export function fetchTopClusters(limit: number) {
    return queryClient.fetchQuery({ queryKey: clusterTopKey(limit), queryFn: () => clustersApi.top(limit) });
}

export function fetchClusterMembers(clusterId: string) {
    return queryClient.fetchQuery({
        queryKey: clusterMembersKey(clusterId),
        queryFn: () => clustersApi.members(clusterId),
    });
}

export class QueryController<T = unknown> implements ReactiveController {
    result: QueryObserverResult<T, Error>;
    private host: ReactiveControllerHost;
    private getOptions: () => {
        queryKey: readonly unknown[];
        queryFn: () => Promise<T> | T;
    };
    private observer: QueryObserver<T, Error>;
    private unsubscribe: (() => void) | undefined;
    private lastKey = '';

    constructor(
        host: ReactiveControllerHost,
        getOptions: () => {
            queryKey: readonly unknown[];
            queryFn: () => Promise<T> | T;
        },
    ) {
        this.host = host;
        this.getOptions = getOptions;
        const options = getOptions();
        this.observer = new QueryObserver(queryClient, options as never);
        this.result = this.observer.getCurrentResult();
        host.addController(this);
    }

    get data(): T | undefined {
        return this.result.data;
    }

    get error(): Error | undefined {
        return this.result.error ?? undefined;
    }

    hostConnected() {
        this.unsubscribe = this.observer.subscribe((result) => {
            this.result = result as QueryObserverResult<T, Error>;
            this.host.requestUpdate();
        });
    }

    hostDisconnected() {
        this.unsubscribe?.();
        this.unsubscribe = undefined;
    }

    hostUpdate() {
        const options = this.getOptions();
        const key = JSON.stringify(options.queryKey);
        if (key !== this.lastKey) {
            this.lastKey = key;
            this.observer.setOptions(options as never);
            this.result = this.observer.getCurrentResult();
        }
    }
}

export function updateArticlesInCache(articleId: string, patch: Partial<Article>) {
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ['articles'] })) {
        const data = query.state.data as { items: Article[] } | undefined;
        if (!data?.items) continue;
        const next = data.items.map((a) => (a.id === articleId ? { ...a, ...patch } : a));
        if (next !== data.items) {
            queryClient.setQueryData(query.queryKey, { ...data, items: next });
        }
    }
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ['home'] })) {
        const data = query.state.data as HomeResponse | undefined;
        if (!data?.sections) continue;
        const sections = data.sections.map((section) => ({
            ...section,
            articles: section.articles.map((a) => (a.id === articleId ? { ...a, ...patch } : a)),
        }));
        queryClient.setQueryData(query.queryKey, { ...data, sections });
    }
}

export function invalidateLibrary(options?: { countsOnly?: boolean }) {
    // Cancel first: on a cold cache TanStack joins an in-flight fetch instead
    // of restarting it, which would strand a bust-superseded queryFn with no
    // replacement. Canceled fetches fail their generation checks and paint
    // nothing; the invalidate below always starts a fresh one.
    return (async () => {
        if (!options?.countsOnly) markLibraryStructureChanged();
        await queryClient.cancelQueries({ queryKey: libraryKey });
        return queryClient.invalidateQueries({ queryKey: libraryKey });
    })();
}

export function invalidateArticles() {
    return Promise.all([
        queryClient.invalidateQueries({ queryKey: ['articles'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
    ]);
}

export function invalidateFrontPage() {
    return queryClient.invalidateQueries({ queryKey: ['front-page'] });
}

export function editionKey(params: { id?: string } = {}) {
    return ['edition', params] as const;
}

export function editionsKey(params: { limit?: number } = {}) {
    return ['editions', params] as const;
}

export function invalidateEdition() {
    return Promise.all([
        queryClient.invalidateQueries({ queryKey: ['edition'] }),
        queryClient.invalidateQueries({ queryKey: ['editions'] }),
    ]);
}
