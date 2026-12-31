import { bustCounts, invalidateArticles, invalidateFrontPage, invalidateLibrary, updateArticlesInCache } from './query';
import { queueOrReport } from '../../services/syncing/outbox';
import { articlesApi } from '../../services/api';
import { markArticlesRead, markArticlesUnread } from '../../db/db';

/**
 * Require a real persistence acknowledgement from POST /articles/state.
 * A stubbed or partial response must not leave the optimistic read paint
 * standing as if the server had recorded it.
 */
export async function commitArticleState(
    updates: Array<{ id: string; read?: boolean; starred?: boolean }>,
): Promise<void> {
    const res = await articlesApi.updateState(updates);
    const persisted = res?.updated ?? 0;
    if (!res?.ok || persisted < updates.length) {
        await invalidateArticles();
        throw new Error(`article state not persisted (${persisted}/${updates.length})`);
    }
}

/** Best-effort local mirror of a read flip so offline stats keep readAt. */
async function stampLocalRead(work: Promise<unknown>): Promise<void> {
    try {
        await work;
    } catch {
        // stats mirror only; the API write already landed
    }
}

/**
 * Bulk read-state writes for the shown list. Awaited: callers refetch
 * unread-only lists right after these return, and firing blind would let
 * just-read articles reappear. Offline failures queue to the outbox and
 * still return true (the optimistic paint is the persisted intent);
 * permanent flush rejections surface when the queue drains.
 */
export async function markShownRead(articleIds: string[]): Promise<boolean> {
    for (const id of articleIds) updateArticlesInCache(id, { read: 1 });
    try {
        await commitArticleState(articleIds.map((id) => ({ id, read: true })));
        await stampLocalRead(markArticlesRead(articleIds));
    } catch (err) {
        console.error('markShownRead failed', err);
        const queued = await queueOrReport(
            articleIds.map((id) => ({ kind: 'article-read' as const, articleId: id, read: true })),
            err,
            'Could not mark articles as read. Check your connection and try again.',
        );
        if (!queued) {
            await invalidateArticles();
            return false;
        }
        await stampLocalRead(markArticlesRead(articleIds));
    }
    bustCounts();
    await invalidateArticles();
    await invalidateLibrary();
    await invalidateFrontPage();
    return true;
}

export async function markShownUnread(articleIds: string[]): Promise<boolean> {
    if (!articleIds.length) return true;
    for (const id of articleIds) updateArticlesInCache(id, { read: 0 });
    try {
        await commitArticleState(articleIds.map((id) => ({ id, read: false })));
        await stampLocalRead(markArticlesUnread(articleIds));
    } catch (err) {
        console.error('markShownUnread failed', err);
        const queued = await queueOrReport(
            articleIds.map((id) => ({ kind: 'article-read' as const, articleId: id, read: false })),
            err,
            'Could not restore the articles as unread. Check your connection and try again.',
        );
        if (!queued) {
            await invalidateArticles();
            return false;
        }
        await stampLocalRead(markArticlesUnread(articleIds));
    }
    bustCounts();
    await invalidateArticles();
    await invalidateLibrary();
    await invalidateFrontPage();
    return true;
}
