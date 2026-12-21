import type { Article } from '../../packages/core/types';
import { type HotRankResult, type HotSignalConfig, type HotSignals, rankHot } from '../discover/ranking';
import { type KeywordPreference, loadKeywordPreferences } from '../storage/keyword-preferences';

/**
 * Reader keyword preferences as hot-ranking evidence. The pure math lives in
 * services/discover/ranking; this module only turns matching keywords into
 * signal strengths. Bundles write their keywords into the same preferences,
 * so a bundle match needs no separate path here.
 */

/** A keyword can add at most this much evidence, however often it repeats. */
const MAX_VOLUME_SIGNAL = 3;
const MAX_SPIN_SIGNAL = 2;
/** A muted keyword is not hidden here; mute filters own hiding. It only sinks. */
const MUTED_VOLUME_WEIGHT = 2;
const WORD_CHAR = /[\p{L}\p{N}]/u;

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Boundary-aware, case-insensitive keyword match: "ai" hits "AI chips" but not
 * "said". Boundaries only apply at ends that are word characters, so a key
 * like "c++" still matches.
 */
export function keywordMatches(haystack: string, key: string): boolean {
    const needle = key.trim().toLowerCase();
    if (!needle) return false;
    const start = WORD_CHAR.test(needle[0] ?? '') ? '(?:^|[^\\p{L}\\p{N}])' : '';
    const end = WORD_CHAR.test(needle[needle.length - 1] ?? '') ? '(?:$|[^\\p{L}\\p{N}])' : '';
    try {
        return new RegExp(`${start}${escapeRegExp(needle)}${end}`, 'iu').test(haystack);
    } catch {
        return false;
    }
}

/** Preferences whose keyword appears in the article title or summary. */
export function matchingPreferences(
    article: Pick<Article, 'title' | 'summary'>,
    preferences: readonly KeywordPreference[] = loadKeywordPreferences(),
): KeywordPreference[] {
    if (!preferences.length) return [];
    const haystack = `${article.title ?? ''} ${article.summary ?? ''}`;
    return preferences.filter((preference) => keywordMatches(haystack, preference.key));
}

function clamp(value: number, limit: number): number {
    return Math.min(limit, Math.max(-limit, value));
}

/** Signed evidence per hot signal from matched keyword preferences. */
export function keywordSignals(matches: readonly KeywordPreference[]): HotSignals {
    let volume = 0;
    let spin = 0;
    for (const match of matches) {
        if (match.volume === 'more') volume += 1;
        else if (match.volume === 'less') volume -= 1;
        else if (match.volume === 'mute') volume -= MUTED_VOLUME_WEIGHT;
        if (match.spin === 'positive') spin += 1;
        else if (match.spin === 'negative') spin -= 1;
    }
    return {
        keywordVolume: clamp(volume, MAX_VOLUME_SIGNAL),
        keywordSpin: clamp(spin, MAX_SPIN_SIGNAL),
    };
}

/** One article's blended hot score, with the untouched base kept as fallback. */
export function rankHotArticle(
    article: Pick<Article, 'title' | 'summary' | 'hot'>,
    preferences: readonly KeywordPreference[] = loadKeywordPreferences(),
    config?: HotSignalConfig,
): HotRankResult {
    const signals = keywordSignals(matchingPreferences(article, preferences));
    return rankHot(article.hot, signals, config);
}

/**
 * Reorder a hot-sorted list by the blended score. Stable on ties (id) like the
 * existing hot comparator, and a no-op when no keyword preferences exist.
 */
export function rankArticlesByHot<T extends Pick<Article, 'id' | 'title' | 'summary' | 'hot'>>(
    articles: readonly T[],
    preferences: readonly KeywordPreference[] = loadKeywordPreferences(),
): T[] {
    if (!preferences.length || articles.length < 2) return [...articles];
    const scored = articles.map((article) => ({ article, score: rankHotArticle(article, preferences).score }));
    scored.sort((a, b) => b.score - a.score || a.article.id.localeCompare(b.article.id));
    return scored.map((entry) => entry.article);
}
