import { capItems } from '../../../../services/pagination';
import { filterMutedArticles, loadMuteRules, type FeedFolderLookup } from '../../../../services/filters/mute-rules';
import { needScore } from '../../../../services/discover/ranking';
import { interleaveArticles } from '../../../../packages/util/feed-mix';
import type { Article, ArticleSort, Feed } from '../../../../packages/core/types';
import { fetchArticlePage } from '../../../../packages/data/query';

export const FEEDS_PER_BATCH = 12;

// Matches the API's clampPageLimit cap for default article pagination.
export const PRIORITY_SCAN_LIMIT = 500;

export function mergeSorted(current: Article[], incoming: Article[], sort: ArticleSort): Article[] {
    const seen = new Map(current.map((a) => [a.id, a]));
    for (const article of incoming) seen.set(article.id, article);
    const now = Date.now();
    const cmp =
        sort === 'hot'
            ? (a: Article, b: Article) => b.hot - a.hot || a.id.localeCompare(b.id)
            : sort === 'oldest'
              ? (a: Article, b: Article) => a.published - b.published || a.id.localeCompare(b.id)
              : sort === 'need'
                ? (a: Article, b: Article) =>
                      needRank(b, now) - needRank(a, now) || b.published - a.published || a.id.localeCompare(b.id)
                : (a: Article, b: Article) => b.published - a.published || a.id.localeCompare(b.id);
    return Array.from(seen.values()).sort(cmp);
}

export function needRank(article: Article, now: number): number {
    return needScore({
        unread: article.read === 0,
        affinity: article.affinity ?? 0,
        clusterGrowth: article.clusterGrowth ?? 0,
        worthy: article.scores?.worthy ?? 0,
        interest: article.scores?.interest ?? 0,
        publishedMs: article.published,
        nowMs: now,
    });
}

export function lookupFromFeeds(feeds: readonly Feed[] | undefined): FeedFolderLookup {
    const out: Record<string, readonly string[]> = {};
    for (const feed of feeds ?? []) out[feed.id] = feed.folderIds;
    return out;
}

export interface FeedFetchContext {
    cursors: Map<string, string | undefined>;
    unreadOnly: boolean;
    hideRead: boolean;
    sort: ArticleSort;
    gen: number;
    currentGen: () => number;
}

export async function fetchOneFeed(
    feed: Feed,
    perFeed: number,
    ctx: FeedFetchContext,
    pages: Map<string, Article[]>,
    lastHasMore: Map<string, boolean>,
): Promise<void> {
    const acc = pages.get(feed.id) ?? [];
    const res = await fetchArticlePage({
        scope: `feed:${feed.id}`,
        unreadOnly: ctx.unreadOnly || ctx.hideRead,
        sort: ctx.sort,
        limit: perFeed,
        cursor: ctx.cursors.get(feed.id),
    });
    pages.set(feed.id, [...acc, ...res.items]);
    lastHasMore.set(feed.id, res.nextCursor !== undefined);
    if (res.nextCursor) ctx.cursors.set(feed.id, res.nextCursor);
}

export async function fetchFeeds(
    targets: Feed[],
    perFeed: number,
    ctx: FeedFetchContext,
    pages: Map<string, Article[]>,
    lastHasMore: Map<string, boolean>,
) {
    for (let i = 0; i < targets.length; i += FEEDS_PER_BATCH) {
        if (ctx.gen !== ctx.currentGen()) return;
        await Promise.all(
            targets.slice(i, i + FEEDS_PER_BATCH).map((feed) => fetchOneFeed(feed, perFeed, ctx, pages, lastHasMore)),
        );
    }
}

export function pickKept(
    windowFeeds: Feed[],
    pages: Map<string, Article[]>,
    existingIds: Set<string>,
    sort: ArticleSort,
    pageSize: number,
    lookup: FeedFolderLookup,
): { kept: Article[]; mutedHidden: number } {
    const rules = loadMuteRules();
    const fresh = windowFeeds.flatMap((f) => (pages.get(f.id) ?? []).filter((a) => !existingIds.has(a.id)));
    const mutedHidden = fresh.length - filterMutedArticles(fresh, rules, lookup).length;
    const visiblePages = windowFeeds.map((f) =>
        filterMutedArticles(pages.get(f.id) ?? [], rules, lookup).filter((a) => !existingIds.has(a.id)),
    );
    const picked =
        sort === 'hot'
            ? interleaveArticles(visiblePages, pageSize)
            : mergeSorted([], visiblePages.flat(), sort).slice(0, pageSize);
    const seen = new Set<string>();
    const visible: Article[] = [];
    for (const a of picked) {
        if (existingIds.has(a.id) || seen.has(a.id)) continue;
        seen.add(a.id);
        visible.push(a);
        if (visible.length >= pageSize) break;
    }
    return { kept: visible, mutedHidden };
}

export async function fetchSinglePage(
    feedId: string | undefined,
    cursors: Map<string, string | undefined>,
    unreadOnly: boolean,
    hideRead: boolean,
    sort: ArticleSort,
    pageSize: number,
    items: Article[],
    lookup: FeedFolderLookup = {},
    priorityOnly = false,
): Promise<{ items: Article[]; hasMore: boolean; nextCursor?: string | undefined; mutedHidden: number }> {
    const key = feedId ?? 'all';
    const cursor = cursors.get(key);
    const scope = feedId ? `feed:${feedId}` : undefined;
    const res = await fetchArticlePage({
        scope,
        unreadOnly: unreadOnly || hideRead,
        sort,
        limit: priorityOnly ? PRIORITY_SCAN_LIMIT : pageSize,
        cursor,
    });
    const next = res.nextCursor;
    const merged = mergeSorted(items, res.items, sort);
    const capped = priorityOnly ? merged : capItems(merged, pageSize);
    const nextItems = filterMutedArticles(capped, loadMuteRules(), lookup);
    return {
        items: nextItems,
        hasMore: priorityOnly ? false : next !== undefined,
        nextCursor: next,
        mutedHidden: capped.length - nextItems.length,
    };
}

export async function fetchFolderPage(
    folderKey: string,
    cursors: Map<string, string | undefined>,
    unreadOnly: boolean,
    hideRead: boolean,
    sort: ArticleSort,
    pageSize: number,
    items: Article[],
    lookup: FeedFolderLookup = {},
    priorityOnly = false,
): Promise<{ items: Article[]; hasMore: boolean; nextCursor?: string | undefined; mutedHidden: number }> {
    const cursor = cursors.get(folderKey);
    const res = await fetchArticlePage({
        scope: folderKey,
        unreadOnly: unreadOnly || hideRead,
        sort,
        limit: priorityOnly ? PRIORITY_SCAN_LIMIT : pageSize,
        cursor,
    });
    const next = res.nextCursor;
    const merged = mergeSorted(items, res.items, sort);
    const capped = priorityOnly ? merged : capItems(merged, pageSize);
    const nextItems = filterMutedArticles(capped, loadMuteRules(), lookup);
    return {
        items: nextItems,
        hasMore: priorityOnly ? false : next !== undefined,
        nextCursor: next,
        mutedHidden: capped.length - nextItems.length,
    };
}
