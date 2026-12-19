import { appConfig, resolveIdentityBase } from '../workbench/config';
import type { CanonicalItem } from '../../types';

export type TopicVolume = 'less' | 'neutral' | 'more' | 'mute';
export type TopicFraming = 'supportive' | 'balanced' | 'opposing' | 'any';

/** Compact per-user topic signal from silo-api (#663). */
export interface SiloTopicSignal {
    topicKey: string;
    label: string;
    volume: TopicVolume;
    framing: TopicFraming;
    handledAt: string;
    updatedAt: string;
}

/** Starter card topic from silo-api (#663): label, counts, titles only. */
export interface StarterTopic {
    topicKey: string;
    label: string;
    articleCount: number;
    sourceCount: number;
    sampleTitles: string[];
    importance: number;
}

export interface TopicSignalWrite {
    topicKey: string;
    label: string;
    volume: TopicVolume;
    framing: TopicFraming;
}

/** Same-origin gateway Silo API base, matching the Wire context fetcher. */
export function siloBase(): string {
    const origin =
        typeof location === 'undefined' ? '' : resolveIdentityBase(appConfig().identityBase, location.origin);
    try {
        return new URL(origin).origin + '/silo/api';
    } catch {
        return '/silo/api';
    }
}

const MIN_WORD_LENGTH = 4;
const MAX_KEYS_PER_ARTICLE = 12;
const TOKEN_SPLIT = /[^a-z0-9]+/;
const SILO_TIMEOUT_MS = 10_000;
const VOLUMES: ReadonlySet<string> = new Set(['less', 'neutral', 'more', 'mute']);
const FRAMINGS: ReadonlySet<string> = new Set(['supportive', 'balanced', 'opposing', 'any']);
const SIGNAL_BOOST = 250;
const FRAMING_BONUS = 100;
const MAX_SIGNAL_DELTA = 500;
const MAX_SAMPLE_TITLES = 3;
const MAX_STARTER_TOPICS = 60;
const MAX_TOPIC_SIGNALS = 200;

let signalsRevision = 0;

/** Monotonic counter bumped when a topic signal is saved or cleared. */
export function topicSignalsRevision(): number {
    return signalsRevision;
}

export function markTopicSignalsChanged(): void {
    signalsRevision += 1;
}

// Must stay in sync with siloapi.topics.TopicKeyExtractor so keys match.
const STOPWORDS: ReadonlySet<string> = new Set([
    'about',
    'across',
    'after',
    'against',
    'also',
    'amid',
    'among',
    'annual',
    'another',
    'around',
    'because',
    'been',
    'before',
    'being',
    'between',
    'breaking',
    'briefing',
    'business',
    'could',
    'daily',
    'does',
    'doing',
    'during',
    'early',
    'eight',
    'every',
    'first',
    'five',
    'follow',
    'from',
    'front',
    'have',
    'having',
    'headlines',
    'here',
    'into',
    'just',
    'latest',
    'live',
    'major',
    'many',
    'market',
    'more',
    'most',
    'much',
    'news',
    'next',
    'nine',
    'only',
    'other',
    'over',
    'report',
    'reports',
    'said',
    'says',
    'seven',
    'should',
    'show',
    'since',
    'some',
    'story',
    'than',
    'that',
    'their',
    'them',
    'then',
    'there',
    'these',
    'they',
    'this',
    'those',
    'three',
    'through',
    'today',
    'under',
    'update',
    'updates',
    'very',
    'video',
    'watch',
    'week',
    'weekly',
    'what',
    'when',
    'where',
    'which',
    'while',
    'will',
    'with',
    'would',
    'year',
    'years',
    'your',
]);

function eligible(token: string): boolean {
    return token.length >= MIN_WORD_LENGTH && !STOPWORDS.has(token);
}

/** Topic keys derived from a title; mirrors the Silo API extractor. */
export function topicKeysOfTitle(title: string | null | undefined): string[] {
    const tokens = (title ?? '')
        .toLowerCase()
        .split(TOKEN_SPLIT)
        .filter((token) => token.length > 0);
    const phrases: string[] = [];
    for (let i = 0; i + 1 < tokens.length; i++) {
        const left = tokens[i] ?? '';
        const right = tokens[i + 1] ?? '';
        if (eligible(left) && eligible(right)) phrases.push(`phrase:${left} ${right}`);
    }
    const words = tokens.filter(eligible).map((token) => `word:${token}`);
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const key of [...phrases, ...words]) {
        if (seen.has(key)) continue;
        seen.add(key);
        keys.push(key);
        if (keys.length === MAX_KEYS_PER_ARTICLE) break;
    }
    return keys;
}

function asVolume(raw: unknown): TopicVolume | null {
    return typeof raw === 'string' && VOLUMES.has(raw) ? (raw as TopicVolume) : null;
}

function asFraming(raw: unknown): TopicFraming | null {
    return typeof raw === 'string' && FRAMINGS.has(raw) ? (raw as TopicFraming) : null;
}

export function parseTopicSignals(data: unknown): SiloTopicSignal[] {
    if (!Array.isArray(data)) return [];
    const out: SiloTopicSignal[] = [];
    const seen = new Set<string>();
    for (const entry of data) {
        if (out.length >= MAX_TOPIC_SIGNALS) break;
        if (typeof entry !== 'object' || entry === null) continue;
        const record = entry as Record<string, unknown>;
        const topicKey = typeof record['topicKey'] === 'string' ? record['topicKey'] : '';
        const volume = asVolume(record['volume']);
        const framing = asFraming(record['framing']);
        if (!topicKey || !volume || !framing || seen.has(topicKey)) continue;
        seen.add(topicKey);
        out.push({
            topicKey,
            label: typeof record['label'] === 'string' ? record['label'] : topicKey,
            volume,
            framing,
            handledAt: typeof record['handledAt'] === 'string' ? record['handledAt'] : '',
            updatedAt: typeof record['updatedAt'] === 'string' ? record['updatedAt'] : '',
        });
    }
    return out;
}

export function parseStarterTopics(data: unknown): StarterTopic[] {
    if (!Array.isArray(data)) return [];
    const out: StarterTopic[] = [];
    const seen = new Set<string>();
    for (const entry of data) {
        if (out.length >= MAX_STARTER_TOPICS) break;
        if (typeof entry !== 'object' || entry === null) continue;
        const record = entry as Record<string, unknown>;
        const topicKey = typeof record['topicKey'] === 'string' ? record['topicKey'] : '';
        if (!topicKey || seen.has(topicKey)) continue;
        seen.add(topicKey);
        const titles = Array.isArray(record['sampleTitles'])
            ? record['sampleTitles']
                  .filter((title): title is string => typeof title === 'string')
                  .slice(0, MAX_SAMPLE_TITLES)
            : [];
        out.push({
            topicKey,
            label: typeof record['label'] === 'string' ? record['label'] : topicKey,
            articleCount: typeof record['articleCount'] === 'number' ? record['articleCount'] : 0,
            sourceCount: typeof record['sourceCount'] === 'number' ? record['sourceCount'] : 0,
            sampleTitles: titles,
            importance: typeof record['importance'] === 'number' ? record['importance'] : 0,
        });
    }
    return out;
}

async function authHeaders(token: string, json: boolean): Promise<Record<string, string>> {
    const headers: Record<string, string> = { 'X-Api-Version': '1', Accept: 'application/json' };
    if (json) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
}

export async function fetchTopicSignals(
    base: string,
    token: string,
    fetchImpl: typeof fetch = fetch,
): Promise<SiloTopicSignal[]> {
    if (!token) return [];
    try {
        const headers = await authHeaders(token, false);
        const response = await fetchImpl(`${base}/users/me/topic-signals`, {
            headers,
            signal: AbortSignal.timeout(SILO_TIMEOUT_MS),
        });
        if (!response.ok) return [];
        return parseTopicSignals((await response.json()) as unknown);
    } catch {
        return [];
    }
}

export async function fetchStarterTopics(
    base: string,
    token: string,
    fetchImpl: typeof fetch = fetch,
): Promise<StarterTopic[]> {
    const path = token ? '/users/me/topic-starter' : '/topics/starter';
    try {
        const headers = await authHeaders(token, false);
        const response = await fetchImpl(`${base}${path}`, {
            headers,
            signal: AbortSignal.timeout(SILO_TIMEOUT_MS),
        });
        if (!response.ok) return [];
        return parseStarterTopics((await response.json()) as unknown);
    } catch {
        return [];
    }
}

export async function saveTopicSignal(
    base: string,
    token: string,
    input: TopicSignalWrite,
    fetchImpl: typeof fetch = fetch,
): Promise<SiloTopicSignal | null> {
    if (!token) return null;
    try {
        const headers = await authHeaders(token, true);
        const response = await fetchImpl(`${base}/users/me/topic-signals`, {
            method: 'PUT',
            headers,
            body: JSON.stringify(input),
            signal: AbortSignal.timeout(SILO_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        return parseTopicSignals([(await response.json()) as unknown])[0] ?? null;
    } catch {
        return null;
    }
}

export async function clearTopicSignal(
    base: string,
    token: string,
    topicKey: string,
    fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
    if (!token) return false;
    try {
        const headers = await authHeaders(token, false);
        const params = new URLSearchParams({ topicKey });
        const response = await fetchImpl(`${base}/users/me/topic-signals?${params.toString()}`, {
            method: 'DELETE',
            headers,
            signal: AbortSignal.timeout(SILO_TIMEOUT_MS),
        });
        return response.ok;
    } catch {
        return false;
    }
}

function itemTitleKeys(item: CanonicalItem): Set<string> {
    return new Set(topicKeysOfTitle(item.title));
}

function matchingSignals(item: CanonicalItem, signals: SiloTopicSignal[]): SiloTopicSignal[] {
    if (signals.length === 0) return [];
    const keys = itemTitleKeys(item);
    return signals.filter((signal) => keys.has(signal.topicKey));
}

/** True when any of the item's topic keys was muted by the reader. */
export function topicSignalsMuteItem(item: CanonicalItem, signals: SiloTopicSignal[]): boolean {
    return matchingSignals(item, signals).some((signal) => signal.volume === 'mute');
}

function itemFraming(item: CanonicalItem): TopicFraming {
    const raw = item.extras['topicFraming'];
    return asFraming(raw) ?? 'balanced';
}

function framingAdjustment(preference: TopicFraming, item: TopicFraming): number {
    if (preference === 'any' || preference === item) return preference === 'any' ? 0 : FRAMING_BONUS;
    if (preference === 'balanced') return 0;
    if (item === 'balanced') return 0;
    return -FRAMING_BONUS;
}

/**
 * Additive rank-time delta from compact topic signals: volume boosts or
 * penalizes matching topics, framing rewards matching article framing when
 * the item carries `extras.topicFraming` (absent framing is neutral).
 */
export function topicSignalDelta(item: CanonicalItem, signals: SiloTopicSignal[]): number {
    if (signals.length === 0) return 0;
    let delta = 0;
    const framing = itemFraming(item);
    for (const signal of matchingSignals(item, signals)) {
        if (signal.volume === 'mute') return -MAX_SIGNAL_DELTA;
        if (signal.volume === 'more') delta += SIGNAL_BOOST;
        else if (signal.volume === 'less') delta -= SIGNAL_BOOST;
        delta += framingAdjustment(signal.framing, framing);
    }
    return Math.max(-MAX_SIGNAL_DELTA, Math.min(MAX_SIGNAL_DELTA, delta));
}
