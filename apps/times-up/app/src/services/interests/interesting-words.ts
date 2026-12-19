/**
 * Starred-word map for per-folder "Interesting" views.
 *
 * Pure and testable: no DOM, no network. The map learns which title words
 * the reader cares about from explicit signals only (stars weigh 4, matching
 * the affinity precedent in mutations.ts where a star records affinity 4 and
 * a read records 1). Folder articles then rank by their average word weight.
 *
 * `toDecisionState` is the documented decision-model attach point: it
 * serializes a bounded candidate set plus the learned scores so a future
 * `jev_ask` call can rank or explain the Interesting list. It never fetches.
 */

import { currentTopicSignals, topicSignalAdjustment, type TopicSignal } from './topics/topic-signals';

const MIN_WORD_LENGTH = 3;
const PERCENT = 100;
const KEEP_FRACTION_SPAN = 0.9;
const MIN_SCORE_SPAN = 1.5;
const DECISION_TOP_WORDS = 50;
export const STAR_WORD_WEIGHT = 4;
export const READ_WORD_WEIGHT = 1;

/**
 * Small English stopword set: function words that carry no topic signal
 * (articles, prepositions, pronouns, auxiliaries). Kept small on purpose —
 * topic words must survive, so only the most frequent glue words are here.
 * Tokens shorter than 3 letters are dropped separately by extractWords.
 */
export const STOPWORDS: ReadonlySet<string> = new Set([
    'the',
    'a',
    'an',
    'and',
    'or',
    'of',
    'to',
    'in',
    'on',
    'for',
    'with',
    'at',
    'by',
    'from',
    'as',
    'is',
    'are',
    'was',
    'were',
    'be',
    'been',
    'it',
    'its',
    'this',
    'that',
    'these',
    'those',
    'you',
    'your',
    'we',
    'our',
    'he',
    'she',
    'they',
    'their',
    'his',
    'her',
    'but',
    'not',
    'no',
    'so',
    'if',
    'then',
    'than',
    'too',
    'very',
    'can',
    'will',
    'just',
    'about',
    'into',
    'over',
    'after',
    'before',
    'up',
    'out',
    'off',
    'vs',
]);

/**
 * Lowercase title tokens with stopwords and short tokens removed.
 * Splits on non-letters so punctuation and numbers never become words.
 */
export function extractWords(title: string): string[] {
    return title
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter((w) => w.length >= MIN_WORD_LENGTH && !STOPWORDS.has(w));
}

/** Starred titles weigh STAR_WORD_WEIGHT each, read titles READ_WORD_WEIGHT. */
export function buildWordMap(
    starred: Array<{ title: string }>,
    read: Array<{ title: string }>,
): Record<string, number> {
    const map: Record<string, number> = {};
    addTitles(map, starred, STAR_WORD_WEIGHT);
    addTitles(map, read, READ_WORD_WEIGHT);
    return map;
}

function addTitles(map: Record<string, number>, articles: Array<{ title: string }>, weight: number): void {
    for (const article of articles) {
        for (const word of extractWords(article.title)) {
            map[word] = (map[word] ?? 0) + weight;
        }
    }
}

/**
 * Fold explicit likes into a learned map without letting decay erase them.
 * A liked title's words are raised to at least the star weight when the word
 * is absent or has decayed to a smaller positive. A word carrying a negative
 * weight stays negative: the reader deranked that topic on purpose. Likes are
 * set, not added, so re-seeding the same batch never inflates the map.
 */
export function mergeStarredWordMap(
    wordMap: Record<string, number>,
    starred: ReadonlyArray<{ title: string }>,
): Record<string, number> {
    const out = { ...wordMap };
    for (const article of starred) {
        for (const word of extractWords(article.title)) {
            const current = out[word];
            if (current === undefined || (current > 0 && current < STAR_WORD_WEIGHT)) out[word] = STAR_WORD_WEIGHT;
        }
    }
    return out;
}

/** True when at least one title word still carries learned weight. */
export function titleHasLearnedWord(title: string, wordMap: Record<string, number>): boolean {
    return extractWords(title).some((word) => wordMap[word] !== undefined);
}

/**
 * Average word weight over the title's tokens. Normalized by token count so
 * long titles do not outrank short ones by word volume alone. 0 when the
 * title has no tokens or none of its words are known.
 */
export function interestingScore(article: { title: string }, wordMap: Record<string, number>): number {
    const tokens = extractWords(article.title);
    if (!tokens.length) return 0;
    let sum = 0;
    for (const token of tokens) sum += wordMap[token] ?? 0;
    return sum / tokens.length;
}

export interface ScoredWord {
    word: string;
    score: number;
}

/** Top n words by weight desc, ties broken alphabetically (deterministic). */
export function topWords(wordMap: Record<string, number>, n: number): ScoredWord[] {
    if (n <= 0) return [];
    return Object.entries(wordMap)
        .map(([word, score]) => ({ word, score }))
        .sort((a, b) => b.score - a.score || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0))
        .slice(0, n);
}

/**
 * Rank articles by their interestingScore desc, ties broken on id
 * (deterministic). Returns a new array; the input is never mutated.
 */
export function rankInteresting<T extends { id: string; title: string }>(
    articles: T[],
    wordMap: Record<string, number>,
): T[] {
    return [...articles].sort(
        (a, b) =>
            interestingScore(b, wordMap) - interestingScore(a, wordMap) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

/**
 * The Interesting bar: only positively scored articles make the view.
 * Zero means nothing is known (or the good and bad exactly cancel), and
 * negatives mean the reader actively dislikes the topic — neither belongs
 * in a view that promises "interesting". Cold start shows nothing, which
 * the empty state already explains.
 */
export function meetsInterestingBar(score: number): boolean {
    return score > 0;
}

/**
 * Default selectivity for the Interesting slider (0 loose … 100 strict).
 * 50 keeps a bit over half of the positively scored batch while demanding
 * a modest absolute score, so a broad word map still hides something.
 */
export const DEFAULT_INTERESTING_STRICTNESS = 50;

/** Clamp any input to an integer 0…100; anything unexpected is the default. */
export function clampInterestingStrictness(n: unknown): number {
    if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_INTERESTING_STRICTNESS;
    return Math.min(PERCENT, Math.max(0, Math.round(n)));
}

/**
 * Fraction of positively scored articles a strictness keeps, before the
 * absolute floor below. 0 keeps everything (legacy `> 0` bar), 50 keeps a
 * bit over half, 100 keeps a tenth — so the default always filters a
 * batch larger than a handful, even when every title shares a learned word.
 */
export function strictnessKeepFraction(strictness: number): number {
    return 1 - (clampInterestingStrictness(strictness) / PERCENT) * KEEP_FRACTION_SPAN;
}

/**
 * Absolute floor for a strictness: average word weight an article needs.
 * Rises from 0 (loose) to 1.5 (strict). Long titles dilute one strong word
 * across many tokens, so without a floor a single weak match still passes;
 * with the default 0.75 a lone star word needs a short title to survive.
 */
export function strictnessMinScore(strictness: number): number {
    return (clampInterestingStrictness(strictness) / PERCENT) * MIN_SCORE_SPAN;
}

/**
 * Ranked Interesting subset for a strictness: positives sorted by score,
 * then the absolute floor, then the top keep-fraction. Batches of ten or
 * fewer keep every positive so a small folder never filters itself empty.
 */
export function selectInteresting<T extends { id: string; title: string; topicFraming?: string | undefined }>(
    articles: T[],
    wordMap: Record<string, number>,
    strictness: number = DEFAULT_INTERESTING_STRICTNESS,
    signals: TopicSignal[] = currentTopicSignals(),
): T[] {
    const s = clampInterestingStrictness(strictness);
    const scored = articles
        .map((article) => {
            const adjustment = topicSignalAdjustment(article, signals);
            const score = interestingScore(article, wordMap) + adjustment.delta;
            return { article, adjustment, score };
        })
        .filter((e) => !e.adjustment.muted && e.score > 0)
        .sort((x, y) => y.score - x.score || (x.article.id < y.article.id ? -1 : x.article.id > y.article.id ? 1 : 0));
    if (scored.length <= 10) return scored.map((e) => e.article);
    const floor = strictnessMinScore(s);
    const qualified = scored.filter((e) => e.score >= floor);
    const keep = Math.max(1, Math.ceil(scored.length * strictnessKeepFraction(s)));
    return qualified.slice(0, keep).map((e) => e.article);
}

export interface DecisionCandidateInput {
    id: string;
    title: string;
    feedId: string;
    hot: number;
}

/**
 * Bounded JSON state for a future decision-model ranking call.
 * Shape: {candidates:[{id,title,feed,hot}], wordScores, affinity}.
 * Never exceeds maxChars and never truncates mid-article: over-budget
 * output drops whole trailing candidates first, then word scores, then
 * affinity entries. Always returns valid JSON.
 */
export function toDecisionState(
    articles: DecisionCandidateInput[],
    wordMap: Record<string, number>,
    affinity: Record<string, number>,
    maxChars: number,
): string {
    let candidates = articles.map((a) => ({ id: a.id, title: a.title, feed: a.feedId, hot: a.hot }));
    const words: Record<string, number> = {};
    for (const { word, score } of topWords(wordMap, DECISION_TOP_WORDS)) words[word] = score;
    const aff: Record<string, number> = { ...affinity };
    const encode = () => JSON.stringify({ candidates, wordScores: words, affinity: aff });
    let out = encode();
    while (out.length > maxChars && candidates.length > 0) {
        candidates = candidates.slice(0, -1);
        out = encode();
    }
    while (out.length > maxChars && dropLastKey(words)) out = encode();
    while (out.length > maxChars && dropLastKey(aff)) out = encode();
    return out;
}

function dropLastKey(obj: Record<string, number>): boolean {
    const keys = Object.keys(obj);
    const last = keys[keys.length - 1];
    if (last === undefined) return false;
    delete obj[last];
    return true;
}
