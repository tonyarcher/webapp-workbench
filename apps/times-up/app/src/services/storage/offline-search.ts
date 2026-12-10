import { getAllArticles } from '../../db/db-query';
import { getFeeds, getFolders } from '../../db/db';
import { searchArticles } from '../discover/search';
import type { Article, Feed, Folder } from '../../packages/core/types';

/**
 * Offline search over the cached IndexedDB library (H1). Used when the
 * network search fails or the browser is offline; ranking and operators
 * come from the same pure engine the command palette uses.
 */
export async function searchLocalLibrary(query: string): Promise<Article[]> {
    const [articles, feeds, folders] = await Promise.all([
        getAllArticles(),
        getFeeds().catch(() => [] as Feed[]),
        getFolders().catch(() => [] as Folder[]),
    ]);
    return searchArticles(query, { articles, feeds, folders }).map((result) => result.article);
}
