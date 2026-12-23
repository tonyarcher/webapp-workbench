import type { Article } from '../../../packages/core/types';
import { authEpoch } from '../../auth';
import { authedFetch, errorMessage } from '../api-client';
import { ApiDomain } from '../api-domain';
import { parseServerStats, type StatsSummary } from '../../export/stats-export';

const NOT_FOUND_STATUS = 404;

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

export interface ArticleStateUpdate {
    id: string;
    read?: boolean;
    starred?: boolean;
}

/** Article reads and writes, including the affinity signal a star records. */
export class ArticlesApi extends ApiDomain {
    page(params: ArticlePageParams = {}): Promise<{ items: Article[]; nextCursor?: string }> {
        const query = new URLSearchParams();
        if (params.scope) query.set('scope', params.scope);
        if (params.unreadOnly) query.set('unreadOnly', '1');
        if (params.sort) query.set('sort', params.sort);
        if (params.cursor) query.set('cursor', params.cursor);
        if (params.limit) query.set('limit', String(params.limit));
        if (params.since) query.set('since', String(params.since));
        if (params.q) query.set('q', params.q);
        return this.get(`/articles?${query}`);
    }

    /** Server-computed mastery aggregates (the API owns the read history). */
    async stats(): Promise<StatsSummary | null> {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const row: unknown = await this.get(`/articles/stats?zone=${encodeURIComponent(zone)}`);
        return parseServerStats(row);
    }

    updateState(updates: ArticleStateUpdate[]): Promise<{ ok: true; updated: number }> {
        return this.post('/articles/state', { updates });
    }

    readBefore(feedIds: string[] | undefined, cutoff: number): Promise<{ ok: true }> {
        return this.post('/articles/read-before', { feedIds, cutoff });
    }

    readAll(feedId?: string): Promise<{ ok: true }> {
        return this.post('/articles/read-all', { feedId });
    }

    recordAffinity(articleId: string, amount: number): Promise<{ ok: true }> {
        return this.post('/affinity', { articleId, amount });
    }
    body(articleId: string): Promise<string | null> {
        const key = `${authEpoch()}:${articleId}`;
        const pending = bodyReads.get(key);
        if (pending) return pending;
        const read = this.readBody(articleId).finally(() => bodyReads.delete(key));
        bodyReads.set(key, read);
        return read;
    }

    private async readBody(articleId: string): Promise<string | null> {
        const res = await authedFetch(`/articles/${encodeURIComponent(articleId)}/body.raw`);
        if (res.status === NOT_FOUND_STATUS) return null;
        if (!res.ok) throw new Error(await errorMessage(res));
        return res.text();
    }
}

/**
 * Body reads in flight, by auth epoch and article id. Two views can ask for
 * the same stored body at once (opening an article while key lines refresh),
 * and without this they each hit the gzip route. Results are deliberately not
 * retained: extraction can replace a short body with the full text, so a
 * later read must see the server's current copy.
 */
const bodyReads = new Map<string, Promise<string | null>>();

export const articlesApi = new ArticlesApi();
