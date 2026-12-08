import { capItems, feedWindow, perFeedLimit } from '../../../../services/pagination';
import { type FeedFolderLookup } from '../../../../services/filters/mute-rules';
import type { Article, ArticleSort, Feed } from '../../../../packages/core/types';
import { mergeSorted, type FeedFetchContext, fetchFeeds, pickKept } from './article-list-paging-single';

async function refillKept(
    windowFeeds: Feed[],
    ctx: FeedFetchContext,
    pages: Map<string, Article[]>,
    lastHasMore: Map<string, boolean>,
    pageSize: number,
    kept: Article[],
    existingIds: Set<string>,
    lookup: FeedFolderLookup,
): Promise<{ kept: Article[]; mutedHidden: number } | null> {
    let next = kept;
    let mutedHidden = 0;
    while (next.length < pageSize) {
        const more = windowFeeds.filter((f) => lastHasMore.get(f.id) === true);
        if (!more.length) break;
        const beforeCount = Array.from(pages.values()).reduce((sum, items) => sum + items.length, 0);
        const refillPerFeed = perFeedLimit(pageSize - next.length, more.length);
        await fetchFeeds(more, refillPerFeed, ctx, pages, lastHasMore);
        if (ctx.gen !== ctx.currentGen()) return null;
        const filled = pickKept(windowFeeds, pages, existingIds, ctx.sort, pageSize, lookup);
        mutedHidden = filled.mutedHidden;
        const afterCount = Array.from(pages.values()).reduce((sum, items) => sum + items.length, 0);
        if (filled.kept.length === next.length && afterCount === beforeCount) break;
        next = filled.kept;
    }
    if (mutedHidden === 0) {
        mutedHidden = pickKept(windowFeeds, pages, existingIds, ctx.sort, pageSize, lookup).mutedHidden;
    }
    return { kept: next, mutedHidden };
}

function finishFeedSetWindow(
    windowFeeds: Feed[],
    lastHasMore: Map<string, boolean>,
    kept: Article[],
    existingItems: Article[],
    sort: ArticleSort,
    pageSize: number,
    mutedHidden: number,
): { kept: Article[]; hasMoreEntries: Array<[string, boolean]>; items: Article[]; mutedHidden: number } {
    const hasMoreEntries = windowFeeds.map((f) => [f.id, lastHasMore.get(f.id) ?? false] as [string, boolean]);
    if (!kept.length) return { kept, hasMoreEntries, items: existingItems, mutedHidden };
    return {
        kept,
        hasMoreEntries,
        items: capItems(mergeSorted(existingItems, kept, sort), pageSize),
        mutedHidden,
    };
}

export async function fetchFeedSetWindow(
    windowFeeds: Feed[],
    cursors: Map<string, string | undefined>,
    _feedHasMore: Map<string, boolean>,
    unreadOnly: boolean,
    hideRead: boolean,
    sort: ArticleSort,
    pageSize: number,
    existingItems: Article[],
    gen: number,
    currentGen: () => number,
    lookup: FeedFolderLookup = {},
): Promise<{
    kept: Article[];
    hasMoreEntries: Array<[string, boolean]>;
    items: Article[];
    mutedHidden: number;
} | null> {
    const pages = new Map<string, Article[]>();
    const lastHasMore = new Map<string, boolean>();
    const perFeed = perFeedLimit(pageSize, windowFeeds.length);
    const ctx: FeedFetchContext = { cursors, unreadOnly, hideRead, sort, gen, currentGen };
    await fetchFeeds(windowFeeds, perFeed, ctx, pages, lastHasMore);
    if (gen !== currentGen()) return null;
    const existingIds = new Set(existingItems.map((a) => a.id));
    const initial = pickKept(windowFeeds, pages, existingIds, sort, pageSize, lookup);
    const refilled = await refillKept(
        windowFeeds,
        ctx,
        pages,
        lastHasMore,
        pageSize,
        initial.kept,
        existingIds,
        lookup,
    );
    if (refilled === null) return null;
    return finishFeedSetWindow(
        windowFeeds,
        lastHasMore,
        refilled.kept,
        existingItems,
        sort,
        pageSize,
        refilled.mutedHidden,
    );
}

export function getActiveFeeds(feeds: Feed[], feedHasMore: Map<string, boolean>): Feed[] {
    return feeds.filter((f) => feedHasMore.get(f.id) !== false);
}

export function nextWindow(feeds: Feed[], offset: number, pageSize: number): Feed[] {
    return feedWindow(feeds, offset, pageSize);
}
