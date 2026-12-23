import {
    fetchHome,
    fetchLibrary,
    fetchSavedArticlesList,
    homeKey,
    promotedLaneKey,
    queryClient,
    savedArticlesKey,
} from '../../packages/data/query';
import type { Article, Feed, Folder, SavedArticleSnapshot } from '../../packages/core/types';
import type { TodaySettings } from '../../services/brief/today-settings';
import { loadWordMap } from '../../services/interests/interesting-settings';
import { mergeStarredWordMap } from '../../services/interests/interesting-words';
import { isSignalEnabled } from '../../services/interests/learning-signals';
import { loadStarredTitles } from '../../services/interests/interesting-starred';
import type { TodayPromotedController } from './today-view-promoted';

/** Enough per-folder candidates for the local section cap and interesting-first sort. */
export const TODAY_CANDIDATES_PER_FOLDER = 20;
/** The aggregate's per-feed window; matches the Interesting candidate bound. */
export const TODAY_CANDIDATE_LIMIT = 200;

export interface TodayLoadedData {
    folders: Folder[];
    feeds: Feed[];
    articles: Article[];
    saved: SavedArticleSnapshot[];
}

export function todayHomeRequest(since: number, settings: TodaySettings, wordMap?: Record<string, number>) {
    return {
        mode: 'today' as const,
        perFolder: TODAY_CANDIDATES_PER_FOLDER,
        candidateLimit: TODAY_CANDIDATE_LIMIT,
        unreadOnly: settings.unreadOnly,
        since,
        excludedFolderIds: settings.excludedFolderIds,
        interestingFirst: settings.interestingFirst,
        ...(wordMap ? { wordMap } : {}),
    };
}

/** The same effective map the Interesting view scores with, when order needs it. */
async function todayWordMap(): Promise<Record<string, number>> {
    const cached = loadWordMap();
    if (!isSignalEnabled('star')) return cached;
    const starred = await loadStarredTitles().catch(() => [] as Array<{ title: string }>);
    return mergeStarredWordMap(cached, starred);
}

export async function loadTodayData(
    since: number,
    promoted: TodayPromotedController,
    force: boolean,
    settings: TodaySettings,
): Promise<TodayLoadedData> {
    if (force) {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['home'] }),
            queryClient.invalidateQueries({ queryKey: savedArticlesKey }),
            queryClient.invalidateQueries({ queryKey: promotedLaneKey() }),
        ]);
    }
    const wordMap = settings.interestingFirst ? await todayWordMap() : undefined;
    const request = todayHomeRequest(since, settings, wordMap);
    const [library, home, saved] = await Promise.all([
        fetchLibrary(),
        fetchHome(request),
        queryClient.fetchQuery({ queryKey: savedArticlesKey, queryFn: () => fetchSavedArticlesList() }).catch(() => []),
        promoted.load(force),
    ]);
    // A feed can sit in several folders, so the same article may repeat.
    const seen = new Set<string>();
    const articles: Article[] = [];
    for (const section of home.sections) {
        for (const article of section.articles) {
            if (seen.has(article.id)) continue;
            seen.add(article.id);
            articles.push(article);
        }
    }
    return { folders: library.folders, feeds: library.feeds, articles, saved };
}

export async function cachedTodayPage(since: number, settings: TodaySettings): Promise<boolean> {
    const wordMap = settings.interestingFirst ? await todayWordMap() : undefined;
    return queryClient.getQueryData(homeKey(todayHomeRequest(since, settings, wordMap))) !== undefined;
}
