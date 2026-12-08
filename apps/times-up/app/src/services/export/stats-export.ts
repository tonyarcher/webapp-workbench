// O4 stats export. Aggregate-only output: no article titles, URLs, ids, or
// reading timestamps leave the browser in the downloadable report.

import { readMinutes } from '../../packages/util/reading-time';
import type { Article } from '../../packages/core/types';

export interface StatsSummary {
    exportedAt: string;
    minutesRead: number;
    finishRate: number;
    articlesRead: number;
    articlesTotal: number;
    focusStreak: number;
    topicMix: Array<{ topic: string; count: number }>;
    monthlyRecap: MonthlyRecap[];
}

export interface MonthlyRecap {
    /** Local calendar month, `YYYY-MM`. */
    month: string;
    articlesRead: number;
    minutesRead: number;
    topTopic: string | null;
}

/** Reads grouped by the local month they were marked read, newest first. */
export function monthlyRecap(articles: Article[]): MonthlyRecap[] {
    const byMonth = new Map<string, { count: number; minutes: number; topics: Map<string, number> }>();
    for (const article of articles) {
        if (article.read !== 1 || !article.readAt) continue;
        const when = new Date(article.readAt);
        const month = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}`;
        const bucket = byMonth.get(month) ?? { count: 0, minutes: 0, topics: new Map<string, number>() };
        bucket.count += 1;
        bucket.minutes += readMinutes(article.content, article.summary, article.bodyWords);
        const topic = article.scores?.topic ?? 'untagged';
        bucket.topics.set(topic, (bucket.topics.get(topic) ?? 0) + 1);
        byMonth.set(month, bucket);
    }
    return [...byMonth.entries()]
        .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
        .map(([month, bucket]) => {
            const topTopic =
                [...bucket.topics.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
            return { month, articlesRead: bucket.count, minutesRead: bucket.minutes, topTopic };
        });
}

export function summarizeStats(articles: Article[], focusStreak: number, now = new Date()): StatsSummary {
    const read = articles.filter((article) => article.read === 1);
    const minutesRead = read.reduce(
        (sum, article) => sum + readMinutes(article.content, article.summary, article.bodyWords),
        0,
    );
    const topics = new Map<string, number>();
    for (const article of read) {
        const topic = article.scores?.topic ?? 'untagged';
        topics.set(topic, (topics.get(topic) ?? 0) + 1);
    }
    return {
        exportedAt: now.toISOString(),
        minutesRead,
        finishRate: articles.length ? read.length / articles.length : 0,
        articlesRead: read.length,
        articlesTotal: articles.length,
        focusStreak,
        topicMix: [...topics.entries()].map(([topic, count]) => ({ topic, count })).sort((a, b) => b.count - a.count),
        monthlyRecap: monthlyRecap(articles),
    };
}

export function statsJson(summary: StatsSummary): string {
    return JSON.stringify(summary, null, 2);
}

function csvCell(value: string): string {
    return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function statsCsv(summary: StatsSummary): string {
    const rows: Array<[string, string]> = [
        ['exportedAt', summary.exportedAt],
        ['minutesRead', String(summary.minutesRead)],
        ['finishRate', String(summary.finishRate)],
        ['articlesRead', String(summary.articlesRead)],
        ['articlesTotal', String(summary.articlesTotal)],
        ['focusStreak', String(summary.focusStreak)],
        ...summary.monthlyRecap.flatMap(
            ({ month, articlesRead, minutesRead, topTopic }): Array<[string, string]> => [
                [`month:${month}:articlesRead`, String(articlesRead)],
                [`month:${month}:minutesRead`, String(minutesRead)],
                [`month:${month}:topTopic`, topTopic ?? ''],
            ],
        ),
        ...summary.topicMix.map(({ topic, count }): [string, string] => [`topic:${topic}`, String(count)]),
    ];
    return rows.map(([key, value]) => `${csvCell(key)},${csvCell(value)}`).join('\n');
}
