/**
 * Compact per-user topic signals from Silo (#663). Read at rank time by the
 * Interesting view: mute drops a topic, more/less boosts or penalizes it, and
 * framing rewards matching article framing when that metadata is present.
 */
import { getAccessToken } from '../../auth';
import { appConfig } from '../../config';

export type TopicVolume = 'less' | 'neutral' | 'more' | 'mute';
export type TopicFraming = 'supportive' | 'balanced' | 'opposing' | 'any';

export interface TopicSignal {
    topicKey: string;
    label: string;
    volume: TopicVolume;
    framing: TopicFraming;
    handledAt: string;
    updatedAt: string;
}

export interface TopicSignalAdjustment {
    muted: boolean;
    delta: number;
}

const MIN_WORD_LENGTH = 4;
const MAX_KEYS_PER_ARTICLE = 12;
const TOKEN_SPLIT = /[^a-z0-9]+/;
const SILO_TIMEOUT_MS = 10_000;
const VOLUMES: ReadonlySet<string> = new Set(['less', 'neutral', 'more', 'mute']);
const FRAMINGS: ReadonlySet<string> = new Set(['supportive', 'balanced', 'opposing', 'any']);
const TOPIC_SIGNAL_WEIGHT = 2;
const FRAMING_BONUS = 0.5;
const MAX_TOPIC_DELTA = 4;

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

let cachedSignals: TopicSignal[] = [];
let generation = 0;
let inFlight: Promise<TopicSignal[]> | null = null;
let inFlightGeneration = -1;

function eligible(token: string): boolean {
    return token.length >= MIN_WORD_LENGTH && !STOPWORDS.has(token);
}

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

export function parseTopicSignals(data: unknown): TopicSignal[] {
    if (!Array.isArray(data)) return [];
    const out: TopicSignal[] = [];
    for (const entry of data) {
        if (typeof entry !== 'object' || entry === null) continue;
        const record = entry as Record<string, unknown>;
        const topicKey = typeof record['topicKey'] === 'string' ? record['topicKey'] : '';
        const volume = asVolume(record['volume']);
        const framing = asFraming(record['framing']);
        if (!topicKey || !volume || !framing) continue;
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

function siloBase(): string {
    const apiBase = appConfig().apiBase;
    if (apiBase) {
        try {
            return new URL(apiBase).origin + '/silo/api';
        } catch {
            // Fall through to the page origin.
        }
    }
    if (typeof location === 'undefined') return '/silo/api';
    try {
        return new URL(import.meta.env.BASE_URL, location.origin).origin + '/silo/api';
    } catch {
        return location.origin + '/silo/api';
    }
}

/** Returns null on transport/HTTP failure so callers can keep the last good cache. */
export async function fetchTopicSignals(
    base: string,
    token: string,
    fetchImpl: typeof fetch = fetch,
): Promise<TopicSignal[] | null> {
    if (!token) return [];
    try {
        const response = await fetchImpl(`${base}/users/me/topic-signals`, {
            headers: {
                'X-Api-Version': '1',
                Accept: 'application/json',
                Authorization: `Bearer ${token}`,
            },
            signal: AbortSignal.timeout(SILO_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        return parseTopicSignals((await response.json()) as unknown);
    } catch {
        return null;
    }
}

/** Fetch the signed-in user's topic signals and update the rank-time cache. */
export async function loadTopicSignals(fetchImpl: typeof fetch = fetch): Promise<TopicSignal[]> {
    const token = await getAccessToken().catch(() => null);
    if (!token) {
        generation++;
        inFlight = null;
        cachedSignals = [];
        return [];
    }
    if (inFlight && inFlightGeneration === generation) return inFlight;
    const requestGeneration = generation;
    const request = (async () => {
        const signals = await fetchTopicSignals(siloBase(), token, fetchImpl);
        if (requestGeneration !== generation) return cachedSignals;
        if (signals !== null) cachedSignals = signals;
        return cachedSignals;
    })();
    inFlight = request;
    inFlightGeneration = requestGeneration;
    try {
        return await request;
    } finally {
        if (inFlight === request) inFlight = null;
    }
}

export function currentTopicSignals(): TopicSignal[] {
    return cachedSignals;
}

/** Drop account-scoped signals on switch/sign-out and ignore in-flight responses. */
export function invalidateTopicSignals(): void {
    generation++;
    inFlight = null;
    cachedSignals = [];
}

export function setTopicSignalsForTest(signals: TopicSignal[]): void {
    generation++;
    inFlight = null;
    cachedSignals = signals;
}

function itemFraming(article: { topicFraming?: string | undefined }): TopicFraming {
    return asFraming(article.topicFraming) ?? 'balanced';
}

function framingAdjustment(preference: TopicFraming, item: TopicFraming): number {
    if (preference === 'any') return 0;
    if (preference === item) return FRAMING_BONUS;
    if (preference === 'balanced' || item === 'balanced') return 0;
    return -FRAMING_BONUS;
}

export function topicSignalAdjustment(
    article: { title: string; topicFraming?: string | undefined },
    signals: TopicSignal[],
): TopicSignalAdjustment {
    if (signals.length === 0) return { muted: false, delta: 0 };
    const keys = new Set(topicKeysOfTitle(article.title));
    let delta = 0;
    const framing = itemFraming(article);
    for (const signal of signals) {
        if (!keys.has(signal.topicKey)) continue;
        if (signal.volume === 'mute') return { muted: true, delta: 0 };
        if (signal.volume === 'more') delta += TOPIC_SIGNAL_WEIGHT;
        else if (signal.volume === 'less') delta -= TOPIC_SIGNAL_WEIGHT;
        delta += framingAdjustment(signal.framing, framing);
    }
    const bounded = Math.max(-MAX_TOPIC_DELTA, Math.min(MAX_TOPIC_DELTA, delta));
    return { muted: false, delta: bounded };
}
