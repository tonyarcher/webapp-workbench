// B4 priority inbox. A must-read lane combines learned interest, front-page
// worthiness, and recency. It reads stored metadata only; no article body is
// fetched or uploaded.

import type { Article } from '../../packages/core/types';

const MS_PER_SECOND = 1000;
const DEFAULT_AGE_DAYS = 30;
const RECENCY_DECAY_DAYS = 3;
const INTEREST_WEIGHT = 0.45;
const WORTHY_WEIGHT = 0.35;
const RECENCY_WEIGHT = 0.2;

export const PRIORITY_THRESHOLD = 0.55;
const DAY_MS = 24 * 60 * 60 * MS_PER_SECOND;

export function priorityScore(article: Article, now = Date.now()): number {
    const interest = article.scores?.interest ?? 0;
    const worthy = article.scores?.worthy ?? 0;
    const ageDays = article.published ? Math.max(0, now - article.published) / DAY_MS : DEFAULT_AGE_DAYS;
    const recency = Math.exp(-ageDays / RECENCY_DECAY_DAYS);
    return INTEREST_WEIGHT * interest + WORTHY_WEIGHT * worthy + RECENCY_WEIGHT * recency;
}

export function isPriorityArticle(article: Article, now = Date.now()): boolean {
    return priorityScore(article, now) >= PRIORITY_THRESHOLD;
}

export function partitionPriorityArticles(
    articles: Article[],
    now = Date.now(),
): { keep: Article[]; hidden: Article[] } {
    const keep: Article[] = [];
    const hidden: Article[] = [];
    for (const article of articles) (isPriorityArticle(article, now) ? keep : hidden).push(article);
    return { keep, hidden };
}
