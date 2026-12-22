import {
    fetchLibrary,
    fetchSavedArticlesList,
    promotedLaneKey,
    queryClient,
    savedArticlesKey,
    todayArticlesKey,
} from '../../packages/data/query';
import { articlesApi } from '../../services/api';
import type { Article, Feed, Folder, SavedArticleSnapshot } from '../../packages/core/types';
import type { TodayPromotedController } from './today-view-promoted';

export interface TodayLoadedData {
    folders: Folder[];
    feeds: Feed[];
    articles: Article[];
    saved: SavedArticleSnapshot[];
}

export async function loadTodayData(
    since: number,
    promoted: TodayPromotedController,
    force: boolean,
): Promise<TodayLoadedData> {
    if (force) {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: todayArticlesKey(since) }),
            queryClient.invalidateQueries({ queryKey: savedArticlesKey }),
            queryClient.invalidateQueries({ queryKey: promotedLaneKey() }),
        ]);
    }
    const [library, page, saved] = await Promise.all([
        fetchLibrary(),
        queryClient.fetchQuery({
            queryKey: todayArticlesKey(since),
            queryFn: () => articlesApi.page({ since, sort: 'newest', limit: 10_000 }),
        }),
        queryClient.fetchQuery({ queryKey: savedArticlesKey, queryFn: () => fetchSavedArticlesList() }).catch(() => []),
        promoted.load(force),
    ]);
    return { folders: library.folders, feeds: library.feeds, articles: page.items, saved };
}

export function cachedTodayPage(since: number): unknown {
    return queryClient.getQueryData(todayArticlesKey(since));
}
