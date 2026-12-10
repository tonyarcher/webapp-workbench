import type { Article } from '../../packages/core/types';
import { stripTags } from '../../packages/util/text';

const MIN_SENTENCE_CHARS = 30;
const MAX_SENTENCE_CHARS = 320;
const MAX_GLOSSARY_HITS = 3;

export function extractTerms(text: string): string[] {
    const acronyms = text.match(/\b[A-Z]{2,6}\b/g) ?? [];
    const unique = [...new Set(acronyms)];
    return unique.filter((t) => !COMMON_STOPWORDS.has(t));
}

const COMMON_STOPWORDS = new Set([
    'THE',
    'AND',
    'FOR',
    'ARE',
    'BUT',
    'NOT',
    'YOU',
    'ALL',
    'CAN',
    'HER',
    'WAS',
    'ONE',
    'OUR',
    'OUT',
    'DAY',
    'GET',
    'HAS',
    'HIM',
    'HIS',
    'HOW',
    'MAN',
    'NEW',
    'NOW',
    'OLD',
    'SEE',
    'TWO',
    'WAY',
    'WHO',
    'BOY',
    'DID',
    'ITS',
    'LET',
    'PUT',
    'SAY',
    'SHE',
    'TOO',
    'USE',
    'CEO',
    'CFO',
    'CTO',
]);

export function termContext(articles: Article[], term: string): string {
    for (const a of articles) {
        const text = a.content ?? a.summary ?? '';
        const idx = text.indexOf(term);
        if (idx >= 0) {
            const start = Math.max(0, idx - 60);
            const end = Math.min(text.length, idx + term.length + 60);
            return text.slice(start, end).replace(/\s+/g, ' ').trim();
        }
    }
    return '';
}

export type GlossaryHitKind = 'expansion' | 'definition' | 'context';

export interface GlossaryHit {
    text: string;
    articleId: string;
    articleTitle: string;
    feedId: string;
    publishedAt: number;
    kind: GlossaryHitKind;
}

const HIT_SCORES: Record<GlossaryHitKind, number> = { expansion: 3, definition: 2, context: 1 };

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitSentences(text: string): string[] {
    return text
        .replace(/\s+/g, ' ')
        .split(/(?<=[.!?])\s+(?=[A-Z0-9"\u201c])/)
        .map((s) => s.trim())
        .filter((s) => s.length >= MIN_SENTENCE_CHARS && s.length <= MAX_SENTENCE_CHARS);
}

function classifySentence(sentence: string, term: string): GlossaryHitKind | null {
    const escaped = escapeRegExp(term);
    if (new RegExp(`\\b${escaped}\\b\\s*\\([^)]{3,90}\\)`, 'i').test(sentence)) return 'expansion';
    if (
        new RegExp(`\\(\\s*${escaped}\\s*\\)`, 'i').test(sentence) &&
        /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,5}\s*\(/.test(sentence)
    ) {
        return 'expansion';
    }
    if (new RegExp(`\\b${escaped}\\b\\s+(is|means|refers to|stands for|known as)\\b`, 'i').test(sentence))
        return 'definition';
    if (sentence.toLowerCase().includes(term.toLowerCase())) return 'context';
    return null;
}

/**
 * Cited definition candidates for a term from the reader's own library.
 * Acronym expansions and defining sentences rank above mere mentions;
 * the article being explained is excluded so answers come from elsewhere.
 */
export function findDefinitions(term: string, articles: Article[], excludeArticleId?: string): GlossaryHit[] {
    const needle = term.trim();
    if (!needle) return [];
    const scored: Array<{ hit: GlossaryHit; score: number }> = [];
    for (const article of articles) {
        if (article.id === excludeArticleId) continue;
        const text = stripTags(article.content ?? '') || article.summary || '';
        for (const sentence of splitSentences(text)) {
            const kind = classifySentence(sentence, needle);
            if (kind)
                scored.push({
                    hit: {
                        text: sentence,
                        articleId: article.id,
                        articleTitle: article.title,
                        feedId: article.feedId,
                        publishedAt: article.published,
                        kind,
                    },
                    score: HIT_SCORES[kind],
                });
        }
    }
    scored.sort((a, b) => b.score - a.score || b.hit.publishedAt - a.hit.publishedAt);
    const seen = new Set<string>();
    const out: GlossaryHit[] = [];
    for (const { hit } of scored) {
        if (seen.has(hit.text)) continue;
        seen.add(hit.text);
        out.push(hit);
        if (out.length >= MAX_GLOSSARY_HITS) break;
    }
    return out;
}
