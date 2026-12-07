// B4 smoke: the must-read lane combines interest, worthiness, and recency.
import { assert } from '../smoke-assert';
import { isPriorityArticle, partitionPriorityArticles, priorityScore } from '../../src/services/reading/priority-inbox';
import type { Article } from '../../src/packages/core/types';

const HIGH_ARTICLE_RECENCY = 0.8;
const HIGH_ARTICLE_SCORE = 0.8;
const STALE_ARTICLE_AGE_DAYS = 20;
const LOW_ARTICLE_RECENCY = 0.1;
const LOW_ARTICLE_SCORE = 0.1;
const TOP_ARTICLE_RECENCY = 0.9;
const TOP_ARTICLE_SCORE = 0.9;
const MILLISECONDS_PER_DAY = 86_400_000;

const now = new Date('2026-11-27T12:00:00Z').getTime();
function article(interest: number, worthy: number, ageDays: number): Article {
    return {
        id: 'a',
        published: now - ageDays * MILLISECONDS_PER_DAY,
        scores: { interest, worthy },
    } as Article;
}

const strong = article(TOP_ARTICLE_SCORE, TOP_ARTICLE_RECENCY, 0);
const weak = article(LOW_ARTICLE_SCORE, LOW_ARTICLE_RECENCY, STALE_ARTICLE_AGE_DAYS);
assert(priorityScore(strong, now) > priorityScore(weak, now), 'strong fresh rows outrank weak old rows');
assert(isPriorityArticle(strong, now), 'a strong fresh row enters the must-read lane');
assert(!isPriorityArticle(weak, now), 'a weak old row stays outside the lane');
assert(
    priorityScore(article(HIGH_ARTICLE_SCORE, HIGH_ARTICLE_RECENCY, 0), now) >
        priorityScore(article(HIGH_ARTICLE_SCORE, HIGH_ARTICLE_RECENCY, 10), now),
    'recency breaks similar scores',
);
const mixed = partitionPriorityArticles([strong, weak], now);
assert(mixed.keep.length === 1 && mixed.keep[0] === strong, 'the lane keeps only must-read rows');
assert(mixed.hidden.length === 1 && mixed.hidden[0] === weak, 'other rows are counted as hidden');

console.log('ok: priority inbox scoring');
