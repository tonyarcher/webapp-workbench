import { articlesApi, feedsApi, syncApi } from '../../services/api';
import { createCoalescer } from '../../services/syncing/coalesce';
import { allSyncKey } from '../../services/syncing/sync-keys';
import {
    invalidateArticles,
    invalidateFrontPage,
    invalidateLibrary,
    updateArticlesInCache,
    libraryKey,
    queryClient,
    bustCounts,
    markCountsChanging,
    type LibraryData,
} from './query';
import type { Article, Feed } from '../core/types';
import {
    accrueEngagement,
    adjustWordMap,
    isDeranked,
    setDeranked,
} from '../../services/interests/interesting-settings';
import { isSignalEnabled } from '../../services/interests/learning-signals';
import { invalidateStarredTitles } from '../../services/interests/interesting-starred';
import {
    DERANK_WORD_CAP,
    DERANK_WORD_WEIGHT,
    ORIGINAL_WORD_CAP,
    ORIGINAL_WORD_WEIGHT,
    SHARE_AFFINITY,
    SHARE_WORD_CAP,
    SHARE_WORD_WEIGHT,
    SUMMARY_AFFINITY,
    SUMMARY_WORD_CAP,
    SUMMARY_WORD_WEIGHT,
} from '../../services/interests/engagement';
import { STAR_WORD_WEIGHT } from '../../services/interests/interesting-words';
import { queueOrReport } from '../../services/syncing/outbox';
import { markAllRead as markAllReadDb, markReadBefore as markReadBeforeDb, setArticleRead } from '../../db/db';
import { commitArticleState } from './mutations-read';

/** Best-effort local mirror of a read flip so offline stats keep readAt. */
async function stampLocalRead(work: Promise<unknown>): Promise<void> {
    try {
        await work;
    } catch {
        // stats mirror only; the API write already landed
    }
}

import { isSharedSnapshotId } from '../../services/export/shared-links';
import { libraryApi } from '../../services/api';
import { opmlApi } from '../../services/api';
import { pruneSettingsForRemoved } from '../../services/syncing/settings/settings-prune-sync';

const STARRED_AFFINITY_SCORE = 4;

// Elevator-button coalescing for refreshes: mashing Refresh joins the
// in-flight job rather than spawning a second sync.
const allSyncs = createCoalescer<string, { queued: number }>();
const feedSyncs = createCoalescer<string, { queued: number }>();

export async function addFeed(url: string): Promise<Feed> {
    const feed = await feedsApi.add(url);
    await invalidateLibrary();
    await invalidateArticles();
    return feed;
}

export async function refreshFeed(feedId: string) {
    return feedSyncs.run(feedId, async () => {
        const result = await syncApi.request({ feedIds: [feedId] });
        markCountsChanging();
        await invalidateLibrary();
        await invalidateArticles();
        return result;
    });
}

export async function syncAllFeeds(
    onProgress?: (done: number, total: number, title: string) => void,
    feedIds?: string[],
) {
    const key = allSyncKey(feedIds);
    if (key === null) return 0;
    onProgress?.(0, 0, '');
    const result = await allSyncs.run(key, () => syncApi.request(feedIds ? { feedIds } : undefined));
    markCountsChanging();
    await invalidateLibrary();
    await invalidateArticles();
    onProgress?.(1, 1, '');
    return result.queued;
}

export async function refreshFolder(folderId: string) {
    const lib = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    const feedIds = lib?.feeds.filter((f) => f.folderIds.includes(folderId)).map((f) => f.id) ?? [];
    if (!feedIds.length) return;
    await syncAllFeeds(undefined, feedIds);
}

export async function importOpmlFile(xml: string) {
    const result = await opmlApi.upload(xml);
    queryClient.setQueryData(libraryKey, (prev) => {
        const prior = (prev ?? { folders: [], feeds: [], savedSearches: [] }) as LibraryData;
        const folders = [...prior.folders];
        for (const folder of result.folders) {
            if (!folders.some((f) => f.id === folder.id)) folders.push(folder);
        }
        const feeds = [...prior.feeds];
        for (const feed of result.feeds) {
            if (!feeds.some((f) => f.id === feed.id)) feeds.push(feed);
        }
        return { folders, feeds, savedSearches: prior.savedSearches };
    });
    await invalidateLibrary();
    return result;
}

export async function exportOpmlFile(): Promise<string> {
    return opmlApi.download();
}

export async function deleteFeeds(ids: string[]) {
    await feedsApi.deleteMany(ids);
    pruneSettingsForRemoved({ feedIds: ids });
    await invalidateLibrary();
    await invalidateArticles();
}

export async function deleteFeed(feedId: string) {
    await feedsApi.delete(feedId);
    pruneSettingsForRemoved({ feedIds: [feedId] });
    await invalidateLibrary();
    await invalidateArticles();
}

export async function deleteFolder(folderId: string) {
    await libraryApi.deleteFolder(folderId);
    pruneSettingsForRemoved({ folderIds: [folderId] });
    await invalidateLibrary();
    await invalidateArticles();
}

export async function renameFolder(folderId: string, title: string) {
    const folder = await libraryApi.renameFolder(folderId, title);
    await invalidateLibrary();
    return folder;
}

export async function moveFeed(feedId: string, folderId: string | null) {
    // Optimistic: the row moves in this frame; the server confirms after.
    const prev = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    if (prev) {
        queryClient.setQueryData(libraryKey, {
            ...prev,
            feeds: prev.feeds.map((f) => (f.id === feedId ? { ...f, folderIds: folderId ? [folderId] : [] } : f)),
        });
    }
    try {
        await feedsApi.setFolders(feedId, folderId ? [folderId] : []);
    } finally {
        await invalidateLibrary();
    }
}

export async function setFeedFolderMembership(feedId: string, folderIds: string[]) {
    await feedsApi.setFolders(feedId, folderIds);
    await invalidateLibrary();
}

export async function reorderFolders(folderIds: string[]) {
    // Optimistic: folders reorder in this frame; the server confirms after.
    const prev = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    if (prev) {
        const order = new Map(folderIds.map((id, i) => [id, i] as const));
        queryClient.setQueryData(libraryKey, {
            ...prev,
            folders: [...prev.folders].sort(
                (a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER),
            ),
        });
    }
    try {
        await libraryApi.reorderFolders(folderIds);
    } finally {
        await invalidateLibrary();
    }
}

export async function createSavedSearch(title: string, query: string, scopeKind: string, scopeId?: string) {
    const created = await libraryApi.addSavedSearch({ title, query, scopeKind, ...(scopeId ? { scopeId } : {}) });
    bustCounts();
    await invalidateLibrary();
    return created;
}

export async function renameSavedSearch(id: string, title: string) {
    const prev = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    if (prev) {
        queryClient.setQueryData(libraryKey, {
            ...prev,
            savedSearches: prev.savedSearches.map((s) => (s.id === id ? { ...s, title } : s)),
        });
    }
    try {
        await libraryApi.updateSavedSearch(id, { title });
    } finally {
        await invalidateLibrary();
    }
}

export async function setSavedSearchAlert(id: string, alert: boolean) {
    const prev = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    if (prev) {
        queryClient.setQueryData(libraryKey, {
            ...prev,
            savedSearches: prev.savedSearches.map((s) => (s.id === id ? { ...s, alert } : s)),
        });
    }
    try {
        await libraryApi.updateSavedSearch(id, { alert });
    } finally {
        await invalidateLibrary();
    }
}

export async function setSavedSearchAlertPush(id: string, alertPush: boolean) {
    const prev = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    if (prev) {
        queryClient.setQueryData(libraryKey, {
            ...prev,
            savedSearches: prev.savedSearches.map((s) => (s.id === id ? { ...s, alertPush } : s)),
        });
    }
    try {
        await libraryApi.updateSavedSearch(id, { alertPush });
    } finally {
        await invalidateLibrary();
    }
}

export async function removeSavedSearch(id: string) {
    const prev = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    if (prev) {
        queryClient.setQueryData(libraryKey, {
            ...prev,
            savedSearches: prev.savedSearches.filter((s) => s.id !== id),
        });
    }
    try {
        await libraryApi.deleteSavedSearch(id);
        pruneSettingsForRemoved({ savedSearchIds: [id] });
    } finally {
        bustCounts();
        await invalidateLibrary();
    }
}

export async function reorderSavedSearches(ids: string[]) {
    const prev = queryClient.getQueryData(libraryKey) as LibraryData | undefined;
    if (prev) {
        const order = new Map(ids.map((id, i) => [id, i] as const));
        queryClient.setQueryData(libraryKey, {
            ...prev,
            savedSearches: [...prev.savedSearches].sort(
                (a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER),
            ),
        });
    }
    try {
        await libraryApi.reorderSavedSearches(ids);
    } finally {
        await invalidateLibrary();
    }
}

export async function markArticleRead(articleId: string): Promise<boolean> {
    updateArticlesInCache(articleId, { read: 1 });
    void articlesApi.recordAffinity(articleId, 1).catch(() => {});
    // Awaited so a subsequent unread-only refetch can't race this write.
    try {
        await commitArticleState([{ id: articleId, read: true }]);
        await stampLocalRead(setArticleRead(articleId, 1));
    } catch (err) {
        console.error('markArticleRead failed', err);
        if (
            !(await queueOrReport(
                [{ kind: 'article-read', articleId, read: true }],
                err,
                'Could not mark the article as read. Check your connection and try again.',
            ))
        ) {
            // Revert the optimistic paint: refetch truth instead of leaving a
            // read-looking row the server never recorded.
            await invalidateArticles();
            await invalidateFrontPage();
            bustCounts();
            await invalidateLibrary();
            return false;
        }
        await stampLocalRead(setArticleRead(articleId, 1));
    }
    bustCounts();
    await invalidateArticles();
    await invalidateLibrary();
    await invalidateFrontPage();
    return true;
}

/**
 * Persist the read flag when a reader opens an article. The caller broadcasts `article-read` so open lists patch the
 * row in place; the row stays visible until the next refresh.
 */
export async function markArticleReadOnOpen(articleId: string): Promise<boolean> {
    try {
        await commitArticleState([{ id: articleId, read: true }]);
        void articlesApi.recordAffinity(articleId, 1).catch(() => {});
        await stampLocalRead(setArticleRead(articleId, 1));
        await invalidateArticles();
        return true;
    } catch (err) {
        console.error('markArticleReadOnOpen failed', err);
        const queued = await queueOrReport(
            [{ kind: 'article-read', articleId, read: true }],
            err,
            'Could not mark the article as read.',
        );
        if (queued) await stampLocalRead(setArticleRead(articleId, 1));
        return queued;
    }
}

export async function markArticleUnread(articleId: string): Promise<boolean> {
    updateArticlesInCache(articleId, { read: 0 });
    try {
        await commitArticleState([{ id: articleId, read: false }]);
        await stampLocalRead(setArticleRead(articleId, 0));
    } catch (err) {
        console.error('markArticleUnread failed', err);
        if (
            !(await queueOrReport(
                [{ kind: 'article-read', articleId, read: false }],
                err,
                'Could not mark the article as unread. Check your connection and try again.',
            ))
        ) {
            await invalidateArticles();
            await invalidateFrontPage();
            bustCounts();
            await invalidateLibrary();
            return false;
        }
        await stampLocalRead(setArticleRead(articleId, 0));
    }
    bustCounts();
    await invalidateArticles();
    await invalidateLibrary();
    await invalidateFrontPage();
    return true;
}

/** The caller supplies the toggled value — it always has the article in hand,
 *  and no shared cache holds article pages to read the prior state from.
 *  The write is awaited: today-view chains its refetch on this resolving,
 *  so a fire-and-forget would let the GET re-show the old star state. */
export async function toggleStar(articleId: string, nowStarred: boolean): Promise<boolean> {
    updateArticlesInCache(articleId, { starred: nowStarred });
    try {
        await commitArticleState([{ id: articleId, starred: nowStarred }]);
        await invalidateArticles();
    } catch (err) {
        console.error('toggleStar failed', err);
        if (
            !(await queueOrReport(
                [{ kind: 'article-star', articleId, starred: nowStarred }],
                err,
                'Could not save the star. Check your connection and try again.',
            ))
        ) {
            await invalidateArticles();
            await invalidateFrontPage();
            return false;
        }
    }
    if (nowStarred) void articlesApi.recordAffinity(articleId, STARRED_AFFINITY_SCORE).catch(() => {});
    // Teach the shadow word map from the toggled title when it is visible in
    // a cached page; the folder filter merges uncounted page stars from its
    // own batch for the rest.
    const title = findCachedArticleTitle(articleId);
    if (title !== undefined && isSignalEnabled('star')) {
        adjustWordMap(title, nowStarred ? STAR_WORD_WEIGHT : -STAR_WORD_WEIGHT, articleId);
    }
    // The seeded likes list is now stale either way: a star must reach the
    // model before its 5-minute TTL, and an unstar must stop seeding a word.
    invalidateStarredTitles();
    await invalidateArticles();
    await invalidateFrontPage();
    return true;
}

/**
 * Star a whole selection with one write. Titles come from the visible
 * items (the caller hands them over, like the toggle reads the cache).
 * Affinity stays per-article and fire-and-forget, matching toggleStar.
 */
export async function bulkStar(items: Array<{ id: string; title: string }>): Promise<boolean> {
    for (const item of items) updateArticlesInCache(item.id, { starred: true });
    try {
        await commitArticleState(items.map((item) => ({ id: item.id, starred: true })));
    } catch (err) {
        console.error('bulkStar failed', err);
        const queued = await queueOrReport(
            items.map((item) => ({ kind: 'article-star' as const, articleId: item.id, starred: true })),
            err,
            'Could not star the selection. Check your connection and try again.',
        );
        if (!queued) {
            await invalidateArticles();
            await invalidateFrontPage();
            return false;
        }
    }
    const teach = isSignalEnabled('star');
    for (const item of items) {
        void articlesApi.recordAffinity(item.id, STARRED_AFFINITY_SCORE).catch(() => {});
        if (teach) adjustWordMap(item.title, STAR_WORD_WEIGHT, item.id);
    }
    invalidateStarredTitles();
    await invalidateArticles();
    await invalidateFrontPage();
    return true;
}

/**
 * A share vouches for the story in public: the strongest local signal
 * (two stars) plus a server affinity touch so the front page and editions
 * feel it too. Fire-and-forget like the other affinity writes; the word
 * map update is what Interesting ranks on.
 */
export function noteShare(articleId: string, title: string): void {
    accrueEngagement(title, SHARE_WORD_WEIGHT, articleId, SHARE_WORD_CAP, 'share');
    if (!isSharedSnapshotId(articleId)) void articlesApi.recordAffinity(articleId, SHARE_AFFINITY).catch(() => {});
}

/**
 * A completed summary means the reader spent model time on this story:
 * star-equivalent locally and on the server. Callers must only call this
 * for freshly produced summaries, not cache hits.
 */
export function noteSummary(articleId: string, title: string): void {
    accrueEngagement(title, SUMMARY_WORD_WEIGHT, articleId, SUMMARY_WORD_CAP, 'summary');
    if (!isSharedSnapshotId(articleId)) void articlesApi.recordAffinity(articleId, SUMMARY_AFFINITY).catch(() => {});
}

/** Leaving the reader to read the original is real interest, local only. */
export function noteOriginal(articleId: string, title: string): void {
    accrueEngagement(title, ORIGINAL_WORD_WEIGHT, articleId, ORIGINAL_WORD_CAP, 'original');
}

/**
 * Explicit "not interesting" toggle. The anti-star: same magnitude as
 * STAR_WORD_WEIGHT, so one derank cancels one star on the same words.
 * Local only — it names a topic, and server affinity only speaks feed,
 * domain and author. Untoggling pays the weight back, capped like the rest.
 */
export function noteDerank(articleId: string, title: string, nowDeranked: boolean): void {
    if (isDeranked(articleId) === nowDeranked) return;
    accrueEngagement(
        title,
        nowDeranked ? -DERANK_WORD_WEIGHT : DERANK_WORD_WEIGHT,
        articleId,
        DERANK_WORD_CAP,
        'derank',
    );
    setDeranked(articleId, nowDeranked);
}

/** Title lookup across cached article pages (articles + front-page lists). */
function findCachedArticleTitle(articleId: string): string | undefined {
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ['articles'] })) {
        const data = query.state.data as { items: Article[] } | undefined;
        const found = data?.items.find((a) => a.id === articleId);
        if (found) return found.title;
    }
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ['front-page'] })) {
        const data = query.state.data as Article[] | undefined;
        const found = data?.find((a) => a.id === articleId);
        if (found) return found.title;
    }
    return undefined;
}

export async function markAllRead(feedId?: string) {
    await articlesApi.readAll(feedId);
    await stampLocalRead(markAllReadDb(feedId));
    await invalidateArticles();
    bustCounts();
    await invalidateLibrary();
    await invalidateFrontPage();
}

export { markShownRead, markShownUnread } from './mutations-read';

export async function markReadBefore(feedIds: string[] | undefined, cutoff: number) {
    await articlesApi.readBefore(feedIds, cutoff);
    if (feedIds !== undefined) {
        for (const feedId of feedIds) await stampLocalRead(markReadBeforeDb(feedId, cutoff));
    } else {
        await stampLocalRead(markReadBeforeDb(undefined, cutoff));
    }
    await invalidateArticles();
    bustCounts();
    await invalidateLibrary();
    await invalidateFrontPage();
}

export * from './mutations-boards';
export * from './mutations-saved';
