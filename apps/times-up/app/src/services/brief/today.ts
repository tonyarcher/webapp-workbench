import type { Article, Feed, Folder } from '../../packages/core/types';

export interface TodaySection {
    folder: Folder;
    articles: Article[];
}

/**
 * Group today's articles into per-folder sections. Each folder contributes
 * its `perFolder` hottest articles across all of its feeds; a folder with
 * nothing today is omitted. Section order follows the sidebar `folders`
 * order. Articles of feeds in multiple folders appear in each section.
 */
function bucketArticles(
    articles: Article[],
    feedById: Map<string, Feed>,
    excluded: Set<string>,
    unreadOnly: boolean,
): Map<string, Article[]> {
    const buckets = new Map<string, Article[]>();
    for (const article of articles) {
        if (unreadOnly && article.read !== 0) continue;
        const feed = feedById.get(article.feedId);
        if (!feed) continue;
        for (const folderId of feed.folderIds) {
            if (excluded.has(folderId)) continue;
            const b = buckets.get(folderId);
            if (b) b.push(article);
            else buckets.set(folderId, [article]);
        }
    }
    return buckets;
}

function isInterestingArticle(article: Article): boolean {
    if (article.starred) return true;
    const interest = article.scores?.interest;
    return typeof interest === 'number' && interest > 0;
}

function orderSections(
    folders: Folder[],
    buckets: Map<string, Article[]>,
    excluded: Set<string>,
    perFolder: number,
    interestingFirst = false,
): TodaySection[] {
    const sections: TodaySection[] = [];
    for (const folder of folders) {
        if (excluded.has(folder.id)) continue;
        const bucket = buckets.get(folder.id);
        if (!bucket?.length) continue;
        const hottest = [...bucket]
            .sort((a, b) => {
                if (interestingFirst) {
                    const ia = isInterestingArticle(a) ? 1 : 0;
                    const ib = isInterestingArticle(b) ? 1 : 0;
                    if (ia !== ib) return ib - ia;
                }
                return b.hot - a.hot || a.id.localeCompare(b.id);
            })
            .slice(0, perFolder);
        sections.push({ folder, articles: hottest });
    }
    return sections;
}

export function buildTodaySections(
    articles: Article[],
    feeds: Feed[],
    folders: Folder[],
    excludedFolderIds: string[],
    perFolder: number,
    unreadOnly = false,
    interestingFirst = false,
): TodaySection[] {
    const feedById = new Map(feeds.map((f) => [f.id, f]));
    const excluded = new Set(excludedFolderIds);
    const buckets = bucketArticles(articles, feedById, excluded, unreadOnly);
    return orderSections(folders, buckets, excluded, perFolder, interestingFirst);
}

/** Same visible set as j/k navigation: dedupe a feed shared by folders. */
export function visibleTodayArticles(sections: TodaySection[]): Article[] {
    const seen = new Set<string>();
    const out: Article[] = [];
    for (const section of sections) {
        for (const article of section.articles) {
            if (seen.has(article.id)) continue;
            seen.add(article.id);
            out.push(article);
        }
    }
    return out;
}
