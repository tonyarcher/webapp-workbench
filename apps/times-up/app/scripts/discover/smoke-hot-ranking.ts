// Hot-ranking smoke: pluggable signal math and keyword volume/spin evidence.
// Run as part of `bun scripts/smoke.ts`.

import { remapIndexById } from '../../src/packages/util/list-order';
import { DEFAULT_HOT_SIGNAL_CONFIG, rankHot } from '../../src/services/discover/ranking';
import {
    keywordMatches,
    keywordSignals,
    matchingPreferences,
    rankArticlesByHot,
    rankHotArticle,
} from '../../src/services/filters/keyword-ranking';
import type { KeywordPreference } from '../../src/services/storage/keyword-preferences';
import { assert } from '../smoke-assert';

const BASE_HOT = 2;
const AI_HOT = 1.2;
const SLIGHTLY_COOLER = 1.1;
const COOL_HOT = 1;
const TIE_HOT = 1;
const EXPECTED_ROWS = 2;
const VOLUME_CAP = 3;
const VOLUME_SIGNAL = 5;
const UNKNOWN_SIGNAL = 100;
const ZERO_WEIGHT = 0;
const DEFAULT_VOLUME_WEIGHT = 0.2;
const CUSTOM_VOLUME_WEIGHT = 0.5;
const CUSTOM_SCORE = 1.5;
const REPEATS = 4;

if (typeof localStorage === 'undefined') {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>)['localStorage'] = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
    };
}

function pref(key: string, volume: KeywordPreference['volume'], spin: KeywordPreference['spin'] = 'any') {
    return { key, volume, spin, updatedAt: 1 } satisfies KeywordPreference;
}

function row(id: string, hot: number, title = '', summary = '') {
    return { id, hot, title, summary, read: 0, published: 0, starred: false, feedId: 'f1' } as const;
}

// Keyword matching is boundary aware, case-insensitive, and phrase-safe.
assert(keywordMatches('AI chips rally', 'ai'), 'a whole word matches');
assert(!keywordMatches('said the model', 'ai'), 'a substring inside another word does not match');
assert(!keywordMatches('OpenAI ships', 'ai'), 'a suffix of a longer word does not match');
assert(keywordMatches('The AI Chips story', 'AI Chips'), 'phrases match case-insensitively');
assert(keywordMatches('uses c++ templates', 'c++'), 'non-word key ends still match');
assert(keywordMatches('café ünïcode', 'café'), 'non-ASCII words match');
assert(!keywordMatches('xcafé', 'café'), 'non-ASCII words keep their boundary');
assert(!keywordMatches('anything', ''), 'an empty key never matches');

// Base hot is the fallback: no preferences, no match, or a zero weight.
const plain = row('a', BASE_HOT, 'cats');
assert(rankHotArticle(plain, []).score === BASE_HOT, 'no preferences keeps the base hot score');
assert(rankHotArticle(plain, [pref('ai', 'more')]).score === BASE_HOT, 'an unmatched keyword keeps the base');
assert(
    rankHot(BASE_HOT, { keywordVolume: VOLUME_SIGNAL }, { weights: { keywordVolume: ZERO_WEIGHT } }).score === BASE_HOT,
    'a zero weight disables a signal',
);
assert(rankHot(BASE_HOT, { keywordVolume: Number.NaN }).score === BASE_HOT, 'a non-finite signal keeps the base');
assert(rankHot(Number.NaN, {}).base === 0, 'a non-finite base falls back to zero');
assert(rankHot(BASE_HOT, { mystery: UNKNOWN_SIGNAL } as never).score === BASE_HOT, 'unknown signals are ignored');

// Volume: more lifts, less sinks, mute sinks harder but never removes.
const ai = row('ai', AI_HOT, 'AI chips');
assert(rankHotArticle(ai, [pref('ai', 'more')]).score > AI_HOT, 'more volume lifts hot');
assert(rankHotArticle(ai, [pref('ai', 'less')]).score < AI_HOT, 'less volume sinks hot');
const muted = rankHotArticle(ai, [pref('ai', 'mute')]);
assert(muted.score < rankHotArticle(ai, [pref('ai', 'less')]).score, 'mute sinks harder than less');
const mutedList = rankArticlesByHot([ai, row('b', SLIGHTLY_COOLER, 'cats')], [pref('ai', 'mute')]);
assert(
    mutedList.length === EXPECTED_ROWS && mutedList.some((a) => a.id === 'ai'),
    'mute downranks without hiding the article',
);

// Spin: positive lifts, negative sinks, balanced/any are neutral.
assert(
    rankHotArticle(ai, [pref('ai', 'more', 'positive')]).score > rankHotArticle(ai, [pref('ai', 'more')]).score,
    'positive spin lifts',
);
assert(
    rankHotArticle(ai, [pref('ai', 'more', 'negative')]).score < rankHotArticle(ai, [pref('ai', 'more')]).score,
    'negative spin sinks',
);
assert(
    rankHotArticle(ai, [pref('ai', 'more', 'balanced')]).score === rankHotArticle(ai, [pref('ai', 'more')]).score,
    'balanced spin is neutral',
);
assert(
    keywordSignals(Array.from({ length: REPEATS }, () => pref('ai', 'more'))).keywordVolume === VOLUME_CAP,
    'volume evidence is capped',
);

// Ordering flips on evidence, keeps ties deterministic, and preserves the list.
const lifted = rankArticlesByHot(
    [row('b', SLIGHTLY_COOLER, 'cats'), row('a', COOL_HOT, 'AI news')],
    [pref('ai', 'more')],
);
assert(lifted[0]?.id === 'a', 'a matched keyword can outrank a slightly hotter row');
const sunk = rankArticlesByHot([row('a', AI_HOT, 'AI news'), row('b', SLIGHTLY_COOLER, 'cats')], [pref('ai', 'less')]);
assert(sunk[0]?.id === 'b', 'less volume drops a row below a cooler one');
const before = [row('b', SLIGHTLY_COOLER, 'cats'), row('a', COOL_HOT, 'AI news')];
const after = rankArticlesByHot(before, [pref('ai', 'more')]);
assert(after[0]?.id === 'a', 're-rank moves the matched row first');
assert(remapIndexById(before, after, 0) === 1, 'the cursor follows its article across a re-rank');
assert(remapIndexById(before, after, -1) === -1, 'no cursor stays no cursor');
const tied = rankArticlesByHot([row('z', TIE_HOT), row('y', TIE_HOT)], []);
assert(tied.map((a) => a.id).join(',') === 'z,y', 'no preferences leaves order untouched');
assert(
    rankArticlesByHot([row('z', TIE_HOT), row('y', TIE_HOT)], [pref('other', 'more')])
        .map((a) => a.id)
        .join(',') === 'y,z',
    'ties fall back to id order',
);
assert(
    matchingPreferences(row('m', TIE_HOT, 'AI', 'summary about chips'), [pref('chips', 'more')]).length === 1,
    'summary is searched too',
);

// The default config is data a slider UI can replace.
assert(
    DEFAULT_HOT_SIGNAL_CONFIG.weights.keywordVolume === DEFAULT_VOLUME_WEIGHT,
    'default volume weight is exposed as data',
);
const custom = rankHot(TIE_HOT, { keywordVolume: 1 }, { weights: { keywordVolume: CUSTOM_VOLUME_WEIGHT } });
assert(custom.score === CUSTOM_SCORE, 'a custom weight retunes the same signal');
