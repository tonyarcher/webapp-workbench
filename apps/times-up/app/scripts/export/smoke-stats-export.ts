// O4 smoke: aggregate-only stats export and CSV escaping.
import { assert } from '../smoke-assert';
import {
    monthlyRecap,
    parseServerStats,
    statsCsv,
    statsJson,
    summarizeStats,
} from '../../src/services/export/stats-export';
import type { Article } from '../../src/packages/core/types';

const FOCUS_STREAK = 3;
const TOTAL_ARTICLES = 3;
const TOTAL_MINUTES_READ = 3;
const ARTICLE_C_WORDS = 400;
const ARTICLE_B_WORDS = 200;
const ARTICLE_A_WORDS = 400;
const ONE_DAY_MS = 86_400_000;
const NOVEMBER_MINUTES = 4;
const NOVEMBER_ARTICLES = 3;
const EXPECTED_FINISH_RATE = 0.4;

function article(id: string, read: 0 | 1, topic: string, words: number, readAt?: number): Article {
    return {
        id,
        title: `Private title ${id}`,
        link: `https://example.com/${id}`,
        read,
        content: Array.from({ length: words }, () => 'word').join(' '),
        summary: '',
        scores: { topic },
        ...(readAt !== undefined ? { readAt } : {}),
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

// ---- monthly recap: groups timestamped reads by local month, newest first ----
const NOV = new Date('2026-11-03T12:00:00').getTime();
const OCT = new Date('2026-10-15T12:00:00').getTime();
const recapArticles = [
    article('n1', 1, 'World', ARTICLE_A_WORDS, NOV),
    article('n2', 1, 'World', ARTICLE_B_WORDS, NOV + ONE_DAY_MS),
    article('n3', 1, 'Tech', ARTICLE_B_WORDS, NOV),
    article('o1', 1, 'Tech', ARTICLE_A_WORDS, OCT),
    article('legacy', 1, 'World', ARTICLE_A_WORDS),
    article('u1', 0, 'World', ARTICLE_A_WORDS, NOV),
];
const recap = monthlyRecap(recapArticles);
assert(recap.map((r) => r.month).join(',') === '2026-11,2026-10', 'recap months sort newest first');
assert(recap[0]!.articlesRead === NOVEMBER_ARTICLES, 'recap counts only timestamped reads in the month');
assert(recap[0]!.minutesRead === NOVEMBER_MINUTES, 'recap sums minutes for the month');
assert(recap[0]!.topTopic === 'World', 'recap picks the top topic of the month');
assert(recap[1]!.topTopic === 'Tech' && recap[1]!.articlesRead === 1, 'the older month keeps its own top topic');
assert(monthlyRecap([]).length === 0, 'an empty library has no recap months');
const recapSummary = summarizeStats(recapArticles, FOCUS_STREAK);
assert(
    recapSummary.monthlyRecap.length === 2 && recapSummary.monthlyRecap[0]!.month === '2026-11',
    'the export summary carries monthly aggregates',
);
assert(!statsJson(recapSummary).includes('Private title'), 'the recap export stays aggregate-only');

const parsed = parseServerStats({
    articlesRead: 4,
    articlesTotal: 10,
    minutesRead: 6,
    topicMix: [
        { topic: 'world', count: 3 },
        { topic: 9, count: 1 },
    ],
    monthlyRecap: [{ month: '2026-11', articlesRead: 2, minutesRead: 3, topTopic: 'world' }],
});
assert(parsed !== null && parsed.finishRate === EXPECTED_FINISH_RATE, 'server stats parse computes the finish rate');
assert(
    parsed.topicMix.length === 1 && parsed.topicMix[0]!.topic === 'world',
    'server stats parse drops malformed topics',
);
assert(parsed.monthlyRecap[0]!.month === '2026-11', 'server stats parse carries the monthly recap');
assert(parseServerStats({ articlesRead: 'four' }) === null, 'malformed server stats are rejected');
assert(parseServerStats(null) === null, 'a null server payload is rejected');
console.log('ok: aggregate-only stats export');
