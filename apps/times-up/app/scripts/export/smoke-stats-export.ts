// O4 smoke: aggregate-only stats export and CSV escaping.
import { assert } from '../smoke-assert';
import { statsCsv, statsJson, summarizeStats } from '../../src/services/export/stats-export';
import type { Article } from '../../src/packages/core/types';

const FOCUS_STREAK = 3;
const TOTAL_ARTICLES = 3;
const TOTAL_MINUTES_READ = 3;
const ARTICLE_C_WORDS = 400;
const ARTICLE_B_WORDS = 200;
const ARTICLE_A_WORDS = 400;

function article(id: string, read: 0 | 1, topic: string, words: number): Article {
    return {
        id,
        title: `Private title ${id}`,
        link: `https://example.com/${id}`,
        read,
        content: Array.from({ length: words }, () => 'word').join(' '),
        summary: '',
        scores: { topic },
    } as Article;
}

const summary = summarizeStats(
    [
        article('a', 1, 'World', ARTICLE_A_WORDS),
        article('b', 1, 'World, "quoted"', ARTICLE_B_WORDS),
        article('c', 0, 'Tech', ARTICLE_C_WORDS),
    ],
    TOTAL_ARTICLES,
    new Date('2026-11-27T12:00:00Z'),
);
assert(summary.minutesRead === TOTAL_MINUTES_READ, 'minutes read sums only read articles');
assert(summary.articlesRead === 2 && summary.articlesTotal === TOTAL_ARTICLES, 'read and total counts are aggregate');
assert(summary.finishRate === 2 / TOTAL_ARTICLES, 'finish rate is read over total');
assert(summary.focusStreak === FOCUS_STREAK, 'focus streak is included');
assert(summary.topicMix[0]?.topic === 'World' && summary.topicMix[0]?.count === 1, 'topic mix counts read articles');

const json = statsJson(summary);
const csv = statsCsv(summary);
for (const forbidden of ['Private title', 'https://example.com', '"id"', 'articleId']) {
    assert(!json.includes(forbidden) && !csv.includes(forbidden), `export carries no ${forbidden}`);
}
assert(csv.includes('"topic:World, ""quoted""",1'), 'CSV escapes commas and quotes');
assert(summarizeStats([], 0).finishRate === 0, 'an empty library has a zero finish rate');

console.log('ok: aggregate-only stats export');
