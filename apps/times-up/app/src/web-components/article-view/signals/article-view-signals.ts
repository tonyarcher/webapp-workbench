import { articleKeywordsOf, type ArticleKeyword } from '../../../services/discover/keywords';
import { loadWordMap } from '../../../services/interests/interesting-settings';
import { readMinutes } from '../../../packages/util/reading-time';
import type { Article, RowHighlight } from '../../../packages/core/types';

const INTEREST_WEIGHT = 0.6;
const WORTHY_WEIGHT = 0.4;
const WORTH_IT_THRESHOLD = 0.7;
const SKIP_THRESHOLD = 0.3;
export const PERCENT = 100;
const MAX_LEARNED_WORDS = 4;
const SPAM_THRESHOLD = 0.5;
export function articleKeywords(article: Article): ArticleKeyword[] {
    return articleKeywordsOf(article.title, article.summary, article.content, loadWordMap());
}

/** Assembled signal labels only; no generated sentence. */
export function worthMinutesVerdict(article: Article): { verdict: string; why: string } {
    const minutes = readMinutes(article.content, article.summary, article.bodyWords);
    const interest = article.scores?.interest ?? 0;
    const worthy = article.scores?.worthy ?? 0;
    const score = interest * INTEREST_WEIGHT + worthy * WORTHY_WEIGHT;
    let verdict = 'Maybe';
    if (score >= WORTH_IT_THRESHOLD) verdict = 'Worth it';
    else if (score < SKIP_THRESHOLD) verdict = 'Skip';
    const why = `Read time ${minutes} min; interest ${(interest * PERCENT).toFixed(0)}%; worthiness ${(worthy * PERCENT).toFixed(0)}%.`;
    return { verdict, why };
}
export function whyLineFor(result: RowHighlight, keywords: ArticleKeyword[], article: Article | null): string {
    const parts: string[] = [];
    const learned = keywords
        .filter((k) => k.score !== 0)
        .slice(0, MAX_LEARNED_WORDS)
        .map((k) => `${k.word} ${k.score > 0 ? '+' : ''}${k.score}`);
    if (learned.length) parts.push(`learned: ${learned.join(', ')}`);
    if (result.interesting !== null && result.interesting !== undefined) {
        parts.push(`Jev interest ${Math.round(result.interesting * PERCENT)}%`);
    }
    if (result.spam != null && result.spam >= SPAM_THRESHOLD) parts.push('looks like boilerplate');
    const minutes = readMinutes(article?.content ?? '', article?.summary, article?.bodyWords);
    if (minutes > 0) parts.push(`${minutes} min read`);
    return parts.join(' · ') || 'selected key excerpts';
}
