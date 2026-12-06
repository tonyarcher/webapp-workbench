import type {
    Article,
    AskRequestBody,
    AskResult,
    Feed,
    Folder,
    RowHighlight,
    SavedArticleSnapshot,
    SavedSearch,
} from '../types';
import type { SummaryLength } from '../ai';
import { API_VERSION, API_VERSION_HEADER, AuthError, apiFetch, apiUrl, authedFetch, errorMessage } from './api-client';
import { getAccessToken, refreshTokens } from './auth';

const UNAUTHORIZED_STATUS = 401;
const NOT_FOUND_STATUS = 404;
const TOO_MANY_REQUESTS_STATUS = 429;

// ---- library (progressive: folders/saved searches, then names, then badges) ----

export async function getLibraryFolders(): Promise<{ folders: Folder[]; savedSearches?: SavedSearch[] }> {
    return apiFetch('/library/folders') as Promise<{ folders: Folder[]; savedSearches?: SavedSearch[] }>;
}

export async function getLibraryFeeds(): Promise<{ feeds: Feed[] }> {
    return apiFetch('/library/feeds') as Promise<{ feeds: Feed[] }>;
}

export async function getLibraryCounts(): Promise<{
    counts: Record<string, number>;
    savedSearchCounts?: Record<string, number>;
}> {
    return apiFetch('/library/counts') as Promise<{
        counts: Record<string, number>;
        savedSearchCounts?: Record<string, number>;
    }>;
}

// ---- folders ----

export async function addFolder(title: string): Promise<Folder> {
    return apiFetch('/folders', {
        method: 'POST',
        body: JSON.stringify({ title }),
    }) as Promise<Folder>;
}

export async function renameFolder(id: string, title: string): Promise<Folder> {
    return apiFetch(`/folders/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ title }),
    }) as Promise<Folder>;
}

export const deleteFolder = (id: string): Promise<{ ok: true }> =>
    apiFetch(`/folders/${id}`, { method: 'DELETE' }) as Promise<{ ok: true }>;

export async function reorderFolders(ids: string[]): Promise<{ ok: true }> {
    return apiFetch('/folders/reorder', {
        method: 'POST',
        body: JSON.stringify({ ids }),
    }) as Promise<{ ok: true }>;
}

// ---- saved searches ----

export async function addSavedSearch(body: {
    title: string;
    query: string;
    scopeKind: string;
    scopeId?: string | undefined;
}): Promise<SavedSearch> {
    return apiFetch('/saved-searches', {
        method: 'POST',
        body: JSON.stringify(body),
    }) as Promise<SavedSearch>;
}

export async function updateSavedSearch(
    id: string,
    body: {
        title?: string;
        query?: string;
        scopeKind?: string;
        scopeId?: string | null;
        alert?: boolean;
        alertPush?: boolean;
    },
): Promise<SavedSearch> {
    return apiFetch(`/saved-searches/${id}`, {
        method: 'PUT',
        body: JSON.stringify(body),
    }) as Promise<SavedSearch>;
}

export async function deleteSavedSearch(id: string): Promise<{ ok: true }> {
    return apiFetch(`/saved-searches/${id}`, { method: 'DELETE' }) as Promise<{ ok: true }>;
}

export async function reorderSavedSearches(ids: string[]): Promise<{ ok: true }> {
    return apiFetch('/saved-searches/reorder', {
        method: 'POST',
        body: JSON.stringify({ ids }),
    }) as Promise<{ ok: true }>;
}

// ---- feeds ----

export async function addFeed(url: string, folderIds?: string[]): Promise<Feed> {
    return apiFetch('/feeds', {
        method: 'POST',
        body: JSON.stringify({ url, folderIds }),
    }) as Promise<Feed>;
}

export const deleteFeeds = (ids: string[]): Promise<{ ok: true }> =>
    apiFetch('/feeds', { method: 'DELETE', body: JSON.stringify({ ids }) }) as Promise<{ ok: true }>;
export const deleteFeed = (id: string): Promise<{ ok: true }> =>
    apiFetch(`/feeds/${id}`, { method: 'DELETE' }) as Promise<{ ok: true }>;

export async function setFeedFolders(id: string, folderIds: string[]): Promise<{ ok: true }> {
    return apiFetch(`/feeds/${id}/folders`, {
        method: 'PUT',
        body: JSON.stringify({ folderIds }),
    }) as Promise<{ ok: true }>;
}

export interface FeedDuplicateFeedJson {
    id: string;
    title: string;
    xmlUrl: string;
    siteUrl: string | null;
    folderIds: string[];
    unreadCount: number;
}

export interface FeedDuplicateGroupJson {
    normalizedUrl: string;
    reason: string;
    feeds: FeedDuplicateFeedJson[];
}

export interface FeedMergeJson {
    survivorId: string;
    mergedIds: string[];
    movedFolders: number;
    remappedStates: number;
}

export async function fetchFeedDuplicates(): Promise<{ groups: FeedDuplicateGroupJson[] }> {
    return apiFetch('/feeds/duplicates') as Promise<{ groups: FeedDuplicateGroupJson[] }>;
}

export async function mergeFeeds(survivorId: string, duplicateIds: string[]): Promise<FeedMergeJson> {
    return apiFetch('/feeds/merge', {
        method: 'POST',
        body: JSON.stringify({ survivorId, duplicateIds }),
    }) as Promise<FeedMergeJson>;
}

// ---- page-as-source preview (P5) ----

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

export async function previewFeed(url: string): Promise<FeedPreviewJson> {
    return apiFetch('/feeds/preview', {
        method: 'POST',
        body: JSON.stringify({ url }),
    }) as Promise<FeedPreviewJson>;
}
export async function discoverFeeds(url: string): Promise<DiscoveryResult> {
    return apiFetch('/sources/discover', {
        method: 'POST',
        body: JSON.stringify({ url }),
    }) as Promise<DiscoveryResult>;
}

export async function previewScrape(url: string, selector?: string): Promise<ScrapePreview> {
    return apiFetch('/sources/preview', {
        method: 'POST',
        body: JSON.stringify({ url, ...(selector ? { selector } : {}) }),
    }) as Promise<ScrapePreview>;
}

export async function addScrapeSource(url: string, selector?: string, urls?: string[]): Promise<Feed> {
    return apiFetch('/sources', {
        method: 'POST',
        body: JSON.stringify({ url, ...(selector ? { selector } : {}), ...(urls ? { urls } : {}) }),
    }) as Promise<Feed>;
}

// ---- articles ----

export interface ArticlePageParams {
    scope?: string | undefined;
    unreadOnly?: boolean | undefined;
    sort?: 'hot' | 'newest' | 'oldest' | 'need' | undefined;
    cursor?: string | undefined;
    limit?: number | undefined;
    since?: number | undefined;
    /** Search query, e.g. `is:starred`. The server ranks and windows it. */
    q?: string | undefined;
}

export async function fetchArticlesPage(
    params: ArticlePageParams = {},
): Promise<{ items: Article[]; nextCursor?: string }> {
    const query = new URLSearchParams();
    if (params.scope) query.set('scope', params.scope);
    if (params.unreadOnly) query.set('unreadOnly', '1');
    if (params.sort) query.set('sort', params.sort);
    if (params.cursor) query.set('cursor', params.cursor);
    if (params.limit) query.set('limit', String(params.limit));
    if (params.since) query.set('since', String(params.since));
    if (params.q) query.set('q', params.q);
    return apiFetch(`/articles?${query}`) as Promise<{ items: Article[]; nextCursor?: string }>;
}

export interface ArticleStateUpdate {
    id: string;
    read?: boolean;
    starred?: boolean;
}

export async function updateArticleState(updates: ArticleStateUpdate[]): Promise<{ ok: true; updated: number }> {
    return apiFetch('/articles/state', {
        method: 'POST',
        body: JSON.stringify({ updates }),
    }) as Promise<{ ok: true; updated: number }>;
}

export async function readBefore(feedIds: string[] | undefined, cutoff: number): Promise<{ ok: true }> {
    return apiFetch('/articles/read-before', {
        method: 'POST',
        body: JSON.stringify({ feedIds, cutoff }),
    }) as Promise<{ ok: true }>;
}

export async function readAll(feedId?: string): Promise<{ ok: true }> {
    return apiFetch('/articles/read-all', {
        method: 'POST',
        body: JSON.stringify({ feedId }),
    }) as Promise<{ ok: true }>;
}

// ---- affinity ----

export async function recordAffinity(articleId: string, amount: number): Promise<{ ok: true }> {
    return apiFetch('/affinity', {
        method: 'POST',
        body: JSON.stringify({ articleId, amount }),
    }) as Promise<{ ok: true }>;
}

// ---- sync ----

export async function requestSync(scope?: 'all' | { feedIds: string[] }): Promise<{ queued: number }> {
    return apiFetch('/sync', {
        method: 'POST',
        body: JSON.stringify({ scope }),
    }) as Promise<{ queued: number }>;
}

// ---- OPML ----

async function apiFetchText(path: string, retried = false): Promise<string> {
    const token = await getAccessToken();
    if (!token) {
        window.dispatchEvent(new CustomEvent('times-up-auth-required'));
        throw new AuthError();
    }
    const res = await fetch(apiUrl(path), {
        headers: { Authorization: `Bearer ${token}`, [API_VERSION_HEADER]: API_VERSION },
    });
    if (res.status === UNAUTHORIZED_STATUS && !retried) {
        const next = await refreshTokens();
        if (next) return apiFetchText(path, true);
        window.dispatchEvent(new CustomEvent('times-up-auth-required'));
        throw new AuthError();
    }
    if (!res.ok) {
        if (res.status === UNAUTHORIZED_STATUS) {
            window.dispatchEvent(new CustomEvent('times-up-auth-required'));
            throw new AuthError();
        }
        throw new Error(res.statusText);
    }
    return res.text();
}

export async function exportOpml(): Promise<string> {
    return apiFetchText('/opml');
}

export interface OpmlImportResult {
    addedFeeds: number;
    addedFolders: number;
    subscribedFeeds: number;
    skippedFeeds: number;
    folders: Folder[];
    feeds: Feed[];
}

export async function importOpmlXml(xml: string): Promise<OpmlImportResult> {
    return apiFetch('/opml', {
        method: 'POST',
        body: JSON.stringify({ xml }),
    }) as Promise<OpmlImportResult>;
}

// ---- saved for later ----

export async function fetchSavedArticles(): Promise<SavedArticleSnapshot[]> {
    const data = await apiFetch('/saved-articles');
    return (data as { items: SavedArticleSnapshot[] }).items;
}

export async function saveArticleForLater(articleId: string): Promise<SavedArticleSnapshot> {
    return apiFetch('/saved-articles', {
        method: 'POST',
        body: JSON.stringify({ articleId }),
    }) as Promise<SavedArticleSnapshot>;
}

export async function unsaveArticleForLater(articleId: string): Promise<{ ok: true }> {
    return apiFetch(`/saved-articles/${encodeURIComponent(articleId)}`, { method: 'DELETE' }) as Promise<{ ok: true }>;
}

// ---- front page ----

export interface FrontPageParams {
    since?: number | undefined;
    unreadOnly?: boolean | undefined;
    limit?: number | undefined;
}

export interface FrontPageJson {
    generatedAt: number;
    articles: Article[];
}

export async function fetchFrontPage(params: FrontPageParams = {}): Promise<FrontPageJson> {
    const q = new URLSearchParams();
    if (params.since) q.set('since', String(params.since));
    if (params.unreadOnly) q.set('unreadOnly', '1');
    if (params.limit) q.set('limit', String(params.limit));
    return apiFetch(`/front-page?${q}`) as Promise<FrontPageJson>;
}

// ---- server AI (admin provider setting; hidden when unavailable) ----

export async function fetchAsk(request: AskRequestBody): Promise<AskResult[]> {
    const data = (await apiFetch('/ask', { method: 'POST', body: JSON.stringify(request) })) as {
        results: AskResult[];
    };
    return data.results;
}

export async function fetchRowHighlights(articleId: string): Promise<RowHighlight> {
    return apiFetch(`/ai/highlights/${encodeURIComponent(articleId)}`) as Promise<RowHighlight>;
}

/** Dynamically extract fuller article text from the source page. */
export async function extractArticle(articleId: string): Promise<{ article: Article; extracted: boolean }> {
    const res = (await apiFetch(`/articles/${encodeURIComponent(articleId)}/extract`, {
        method: 'POST',
    })) as { article: Article; extracted: boolean };
    return { article: res.article, extracted: res.extracted === true };
}

export async function fetchArticleBody(articleId: string): Promise<string | null> {
    const res = await authedFetch(`/articles/${encodeURIComponent(articleId)}/body.raw`);
    if (res.status === NOT_FOUND_STATUS) return null;
    if (!res.ok) throw new Error(await errorMessage(res));
    return res.text();
}

/** Storage tier status. Sizes are bytes; no article ids or payloads cross this boundary. */
export interface StorageStatus {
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
}

export async function fetchStorageStatus(): Promise<StorageStatus> {
    return apiFetch('/storage/status') as Promise<StorageStatus>;
}

/** Purge old cold objects. Article rows and reading state are never deleted. */
export async function purgeStoredBodies(): Promise<number> {
    const res = (await apiFetch('/storage/purge', { method: 'POST' })) as { purged?: number };
    return typeof res.purged === 'number' ? res.purged : 0;
}

export interface ServerAiStatus {
    available: boolean;
    provider: string;
    model: string;
}

export async function aiStatus(): Promise<ServerAiStatus> {
    return apiFetch('/ai/status') as Promise<ServerAiStatus>;
}

export async function requestServerSummary(
    title: string | undefined,
    text: string,
    length: SummaryLength = 'standard',
): Promise<{ summary: string }> {
    return apiFetch('/ai/summarize', {
        method: 'POST',
        body: JSON.stringify({ title, text, length }),
    }) as Promise<{ summary: string }>;
}

// ---- migration ----

export interface MigratePayload {
    folders: Array<{ title: string; sortOrder?: number | undefined }>;
    feeds: Array<{
        url: string;
        title?: string | undefined;
        siteUrl?: string | undefined;
        folderTitles?: string[] | undefined;
    }>;
    states: Array<{
        feedUrl: string;
        guid?: string | undefined;
        link?: string | undefined;
        read: boolean;
        readAt?: number | undefined;
        starred: boolean;
    }>;
    affinity: Array<{ key: string; value: number }>;
}

export async function migrateLibrary(
    payload: MigratePayload,
): Promise<{ feedsAdded: number; foldersAdded: number; statesQueued: number }> {
    return apiFetch('/migrate/library', {
        method: 'POST',
        body: JSON.stringify(payload),
    }) as Promise<{ feedsAdded: number; foldersAdded: number; statesQueued: number }>;
}

// ---- editions (front page newspaper) ----

/** apiFetch twin that preserves the HTTP status so callers can map 404/429. */
export class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

/** Thrown by buildEdition when the server answers 429 (build quota spent). */
export class QuotaError extends Error {
    constructor(message = 'Edition build quota reached — try again later.') {
        super(message);
        this.name = 'QuotaError';
    }
}

export async function apiFetchWithStatus(path: string, init?: RequestInit): Promise<unknown> {
    const res = await authedFetch(path, init);
    if (res.status === UNAUTHORIZED_STATUS) {
        window.dispatchEvent(new CustomEvent('times-up-auth-required'));
        throw new AuthError();
    }
    if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
    return res.json() as Promise<unknown>;
}

/** Queue a build over the last windowHours of articles. 429 → QuotaError. */
export async function buildEdition(windowHours: number, sectionCount: number): Promise<{ id: string; status: string }> {
    try {
        const json = (await apiFetchWithStatus(
            `/editions/build?windowHours=${windowHours}&sectionCount=${sectionCount}`,
            {
                method: 'POST',
            },
        )) as { id?: unknown; status?: unknown };
        return {
            id: typeof json.id === 'string' ? json.id : '',
            status: typeof json.status === 'string' ? json.status : 'building',
        };
    } catch (err) {
        if (err instanceof ApiError && err.status === TOO_MANY_REQUESTS_STATUS) throw new QuotaError();
        throw err;
    }
}

// ---- bundles (D5 starter packs) ----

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

export async function fetchBundles(): Promise<BundleJson[]> {
    const res = (await apiFetch('/bundles')) as { bundles?: BundleJson[] };
    return Array.isArray(res.bundles) ? res.bundles : [];
}

export async function importBundle(id: string): Promise<OpmlImportResult> {
    return apiFetch(`/bundles/${encodeURIComponent(id)}/import`, { method: 'POST' }) as Promise<OpmlImportResult>;
}

export * from './api-boards';
