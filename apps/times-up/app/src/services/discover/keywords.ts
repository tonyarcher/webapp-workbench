/**
 * Per-article keyword list. Derived from the article text so every article
 * has keywords to show, with the reader's learned weight attached to each.
 * Learned words (positive or deranked) sort first, then by frequency.
 */
import { extractWords } from '../interests/interesting-words';

export interface ArticleKeyword {
    word: string;
    score: number;
}

const MAX_KEYWORDS = 16;
const MAX_TEXT = 20_000;

export function articleKeywordsOf(
    title: string,
    summary: string | undefined,
    content: string | undefined,
    wordMap: Record<string, number>,
    max = MAX_KEYWORDS,
): ArticleKeyword[] {
    const raw = `${title} ${summary ?? ''} ${(content ?? '').replace(/<[^>]+>/g, ' ')}`.slice(0, MAX_TEXT);
    const counts = new Map<string, number>();
    for (const word of extractWords(raw)) counts.set(word, (counts.get(word) ?? 0) + 1);
    return [...counts.entries()]
        .map(([word, count]) => ({ word, count, score: wordMap[word] ?? 0 }))
        .sort((a, b) => Math.abs(b.score) - Math.abs(a.score) || b.count - a.count || a.word.localeCompare(b.word))
        .slice(0, max)
        .map(({ word, score }) => ({ word, score }));
}
import type { KeywordPreference, KeywordSpin, KeywordVolume } from '../storage/keyword-preferences';

export interface KeywordCandidate {
    key: string;
    count: number;
    volume: KeywordVolume;
    spin: KeywordSpin;
}

/** Source-label words shorter than this are noise ("the", "app"). */
const MIN_CANDIDATE_LENGTH = 4;
const MAX_CANDIDATES = 40;
const VOLUME_RANK: Record<KeywordVolume, number> = { more: 2, less: 1, mute: 0 };

function addCandidate(counts: Map<string, number>, raw: string | null | undefined, minLength = 1): void {
    const key = raw?.trim().toLowerCase();
    if (!key || key.length < minLength) return;
    counts.set(key, (counts.get(key) ?? 0) + 1);
}

/**
 * Lightweight keyword candidates from what the reader already sees: wire
 * interest labels and the words in source names. Ranked by the saved volume
 * (more, then less, then mute), then by how often the word appeared, then
 * alphabetically. No topic import and no server round trip.
 */
export function rankKeywordCandidates(
    interests: readonly string[],
    sourceLabels: readonly string[],
    preferences: readonly KeywordPreference[],
    max = MAX_CANDIDATES,
): KeywordCandidate[] {
    const counts = new Map<string, number>();
    for (const interest of interests) addCandidate(counts, interest);
    for (const label of sourceLabels) {
        for (const part of label.split(/[^\p{L}\p{N}]+/u)) addCandidate(counts, part, MIN_CANDIDATE_LENGTH);
    }
    const prefs = new Map(preferences.map((preference) => [preference.key, preference]));
    const volumeOf = (key: string): KeywordVolume => prefs.get(key)?.volume ?? 'more';
    return [...counts.entries()]
        .sort(
            (a, b) =>
                VOLUME_RANK[volumeOf(b[0])] - VOLUME_RANK[volumeOf(a[0])] || b[1] - a[1] || a[0].localeCompare(b[0]),
        )
        .slice(0, max)
        .map(([key, count]) => ({
            key,
            count,
            volume: volumeOf(key),
            spin: prefs.get(key)?.spin ?? 'any',
        }));
}
