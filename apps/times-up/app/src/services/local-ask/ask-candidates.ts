import { getFeeds, getFolders } from '../../db/db';
import { getAllArticles } from '../../db/db-query';
import type { Article, Feed, Folder } from '../../packages/core/types';
import { boardsApi } from '../api';
import type { AskScopeKind } from '../ask';
import { searchArticlesWithMeta } from '../discover/search';

const DEFAULT_CANDIDATE_LIMIT = 20;
const SCOPE_SEPARATOR = ':';

export interface AskScope {
    kind: AskScopeKind;
    id: string;
}

export interface AskCandidateQuery {
    question: string;
    scope?: string | undefined;
    fromMs?: number | undefined;
    toMs?: number | undefined;
    limit?: number | undefined;
}

/** `kind:id` from the ask form; `all` carries no id. */
export function parseAskScope(scope: string | undefined): AskScope {
    if (!scope) return { kind: 'all', id: '' };
    const [kind, ...rest] = scope.split(SCOPE_SEPARATOR);
    const id = rest.join(SCOPE_SEPARATOR);
    if (kind === 'folder' || kind === 'feed' || kind === 'board') return { kind, id };
    return { kind: 'all', id: '' };
}

export interface AskScopeContext {
    feeds: readonly Feed[];
    boardArticleIds?: ReadonlySet<string> | undefined;
    fromMs?: number | undefined;
    toMs?: number | undefined;
}

/** Apply the chosen scope and date range before ranking. */
export function filterAskArticles(articles: readonly Article[], scope: AskScope, context: AskScopeContext): Article[] {
    const folderFeedIds =
        scope.kind === 'folder' && scope.id
            ? new Set(context.feeds.filter((feed) => feed.folderIds.includes(scope.id)).map((feed) => feed.id))
            : undefined;
    return articles.filter((article) => {
        if (scope.kind === 'feed' && article.feedId !== scope.id) return false;
        if (folderFeedIds && !folderFeedIds.has(article.feedId)) return false;
        if (context.boardArticleIds && !context.boardArticleIds.has(article.id)) return false;
        if (context.fromMs !== undefined && article.published < context.fromMs) return false;
        if (context.toMs !== undefined && article.published > context.toMs) return false;
        return true;
    });
}

/**
 * Rank scoped articles against the question with the shared search engine.
 * Articles the query does not match fill the tail newest-first, so a vague
 * question still has context to work with.
 */
export function rankAskArticles(
    question: string,
    articles: readonly Article[],
    feeds: readonly Feed[],
    folders: readonly Folder[],
): Article[] {
    const matched = searchArticlesWithMeta(question, {
        articles: [...articles],
        feeds: [...feeds],
        folders: [...folders],
    }).results.map((result) => result.article);
    const seen = new Set(matched.map((article) => article.id));
    const rest = articles.filter((article) => !seen.has(article.id)).sort((a, b) => b.published - a.published);
    return [...matched, ...rest];
}

async function loadBoardArticleIds(boardId: string): Promise<Set<string>> {
    try {
        const entries = await boardsApi.entries(boardId);
        return new Set(entries.map((entry) => entry.articleId).filter(Boolean));
    } catch {
        return new Set();
    }
}

/** Candidate articles from the local library, newest/most relevant first. */
export async function retrieveAskArticles(query: AskCandidateQuery): Promise<{ articles: Article[]; feeds: Feed[] }> {
    const [articles, feeds, folders] = await Promise.all([
        getAllArticles(),
        getFeeds().catch(() => [] as Feed[]),
        getFolders().catch(() => [] as Folder[]),
    ]);
    const scope = parseAskScope(query.scope);
    const boardArticleIds = scope.kind === 'board' && scope.id ? await loadBoardArticleIds(scope.id) : undefined;
    const scoped = filterAskArticles(articles, scope, {
        feeds,
        boardArticleIds,
        fromMs: query.fromMs,
        toMs: query.toMs,
    });
    const ranked = rankAskArticles(query.question, scoped, feeds, folders);
    return { articles: ranked.slice(0, query.limit ?? DEFAULT_CANDIDATE_LIMIT), feeds };
}
