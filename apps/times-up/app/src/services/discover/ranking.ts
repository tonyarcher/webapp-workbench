const TRACKING_PARAMS = new Set([
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'utm_id',
    'fbclid',
    'gclid',
    'yclid',
    'igshid',
    'ref',
    'ref_src',
    'mc_cid',
    'mc_eid',
]);

/**
 * Canonicalize a URL so the same story from different feeds maps to the same key.
 * Everything else in ranking is computed locally from this — no external services.
 */

const SYNDICATION_WEIGHT = 3;
const MAX_COMMENTS_CREDIT = 50;
const LONG_FORM_MIN_WORDS = 1000;
const LONG_FORM_SCORE = 3;
const SUBSTANTIAL_MIN_WORDS = 250;
const SHORT_MIN_WORDS = 50;
const LINK_SCORE_MIN_LINKS = 3;
const AFFINITY_BOOST_CAP = 4;
const AFFINITY_BOOST_SCALE = 1.5;
const HOUR_MS = 3_600_000;
const VELOCITY_BONUS_CAP = 3;
const MS_PER_SECOND = 1000;
const NEED_RECENCY_DAYS = 7;
export function normalizeLink(url: string): string {
    try {
        const u = new URL(url);
        u.hash = '';
        u.protocol = 'https:';
        u.hostname = u.hostname.replace(/^www\./, '');
        for (const p of TRACKING_PARAMS) u.searchParams.delete(p);
        const path = u.pathname.replace(/\/+$/, '');
        return `${u.hostname}${path}${u.search}`;
    } catch {
        return url;
    }
}

/**
 * Engagement-independent popularity signal, derived locally:
 *   +1 base
 *   +3 per additional subscribed feed carrying the same story (syndication)
 *   +1 per comment reported by the feed (capped)
 */
export function popularityScore(syndicationCount: number, comments: number): number {
    return (
        1 +
        SYNDICATION_WEIGHT * Math.max(0, syndicationCount - 1) +
        Math.min(Math.max(0, comments), MAX_COMMENTS_CREDIT)
    );
}

/**
 * "Sneaky" engagement proxy derived purely from an article's own structure.
 * No engagement data exists, so we approximate likely-important stories from
 * media presence, substance, and clickbait/urgency cues in the title.
 */
export interface EngagementInput {
    title: string;
    content?: string | undefined;
    summary?: string | undefined;
    author?: string | undefined;
    media?: string | undefined;
}

const URGENCY_WORDS = new Set([
    'breaking',
    'live',
    'exclusive',
    'just',
    'update',
    'top',
    'best',
    'new',
    'analysis',
    'watch',
    'explained',
]);

function stripTags(html: string | undefined): string {
    if (!html) return '';
    return html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function mediaScore(input: EngagementInput, content: string): number {
    if (input.media) return 2;
    if (/<img[\s>]/i.test(content)) return 2;
    return 0;
}

function substanceScore(content: string): number {
    const words = stripTags(content).split(/\s+/).filter(Boolean).length;
    if (words >= LONG_FORM_MIN_WORDS) return LONG_FORM_SCORE;
    if (words >= SUBSTANTIAL_MIN_WORDS) return 2;
    if (words >= SHORT_MIN_WORDS) return 1;
    return 0;
}

function titleScore(title: string): number {
    let s = 0;
    if (title.includes('!')) s += 1;
    if (title.includes('?')) s += 1;
    if (/\b[A-Z]{3,}\b/.test(title)) s += 1;
    if (/\d/.test(title)) s += 1;
    const words = title
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(Boolean);
    if (words.some((w) => URGENCY_WORDS.has(w))) s += 1;
    if (title.includes(': ')) s += 1;
    return s;
}

function linkScore(content: string): number {
    const count = (content.match(/<a[\s>]/gi) ?? []).length;
    return count >= LINK_SCORE_MIN_LINKS ? 1 : 0;
}

export function contentEngagement(input: EngagementInput): number {
    const content = input.content ?? '';
    const title = input.title ?? '';
    let score = 0;
    score += mediaScore(input, content);
    score += substanceScore(content);
    score += titleScore(title);
    if (input.author) score += 1;
    score += linkScore(content);
    return score;
}

/** Turn raw accumulated affinity into a bounded per-article boost (0..4). */
export function affinityBoostScore(affinity: number): number {
    return Math.min(AFFINITY_BOOST_CAP, Math.log10(1 + Math.max(0, affinity)) * AFFINITY_BOOST_SCALE);
}

const VELOCITY_WINDOW_MS = 24 * HOUR_MS;

/**
 * Reward a story that is spreading across subscribed feeds right now:
 * each additional feed carrying it contributes more while it's still fresh.
 */
export function velocityBonus(extraFeedCount: number, ageMs: number | undefined): number {
    if (!ageMs || ageMs < 0 || ageMs > VELOCITY_WINDOW_MS) return 0;
    const recency = 1 - ageMs / VELOCITY_WINDOW_MS;
    return Math.min(VELOCITY_BONUS_CAP, extraFeedCount * recency);
}

const REDDIT_EPOCH = 1_134_028_003;
const HOT_GRAVITY = 90_000;

/**
 * Reddit-style hot ranking with a richer local signal. Uses a fixed anchor epoch
 * so the score of a story is stable between syncs (no periodic recomputation):
 * newer stories rank higher, and a ~10x popularity+engagement edge offsets
 * roughly a day of age.
 */
export function hotScore(popularity: number, engagement: number, publishedMs: number): number {
    const p = Math.max(popularity + Math.max(0, engagement), 1);
    return Math.log10(p) + (publishedMs / MS_PER_SECOND - REDDIT_EPOCH) / HOT_GRAVITY;
}

const NEED_RECENCY_WINDOW_MS = NEED_RECENCY_DAYS * 24 * HOUR_MS;
const NEED_UNREAD_WEIGHT = 0.3;
const NEED_AFFINITY_WEIGHT = 0.2;
const NEED_GROWTH_WEIGHT = 0.15;
const NEED_QUALITY_WEIGHT = 0.2;
const NEED_RECENCY_WEIGHT = 0.15;
const NEED_GROWTH_SATURATION = 3;
const AFFINITY_MAX = 4;

/**
 * Deterministic per-reader NEED rank. Higher means see it sooner. Blend
 * (weights sum to 1): unread, normalized affinity, cluster growth, worthy/interest
 * average, and 7-day recency decay. No article body is read.
 */
export function needScore(input: {
    unread: boolean;
    affinity: number;
    clusterGrowth: number;
    worthy: number;
    interest: number;
    publishedMs: number;
    nowMs: number;
}): number {
    const unreadSignal = input.unread ? 1 : 0;
    const affinitySignal = Math.min(1, Math.max(0, affinityBoostScore(input.affinity) / AFFINITY_MAX));
    const growth = Math.max(0, input.clusterGrowth);
    const growthSignal = growth <= 0 ? 0 : growth / (growth + NEED_GROWTH_SATURATION);
    const qualitySignal = (clamp01(input.worthy) + clamp01(input.interest)) / 2;
    const ageMs = Math.max(0, input.nowMs - input.publishedMs);
    const recencySignal = Math.min(1, Math.max(0, 1 - ageMs / NEED_RECENCY_WINDOW_MS));
    return (
        NEED_UNREAD_WEIGHT * unreadSignal +
        NEED_AFFINITY_WEIGHT * affinitySignal +
        NEED_GROWTH_WEIGHT * growthSignal +
        NEED_QUALITY_WEIGHT * qualitySignal +
        NEED_RECENCY_WEIGHT * recencySignal
    );
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
}

const HOT_VOLUME_SIGNAL = 'keywordVolume';
const HOT_SPIN_SIGNAL = 'keywordSpin';

/** Preference signals that can nudge the base hot score. Adding one here is
 * the whole extension point: rankHot reads it by id and the weights are data. */
export const HOT_SIGNAL_IDS = [HOT_VOLUME_SIGNAL, HOT_SPIN_SIGNAL] as const;
export type HotSignalId = (typeof HOT_SIGNAL_IDS)[number];

/** Raw signed strength per signal, before weights. Absent means no evidence. */
export type HotSignals = Partial<Record<HotSignalId, number>>;

/**
 * Weights are data, not code, so a future slider UI can retune ranking per
 * reader without editing the math. A zero or missing weight disables a signal.
 */
export interface HotSignalConfig {
    weights: Partial<Record<HotSignalId, number>>;
}

export const DEFAULT_HOT_SIGNAL_CONFIG: HotSignalConfig = {
    weights: { [HOT_VOLUME_SIGNAL]: 0.2, [HOT_SPIN_SIGNAL]: 0.1 },
};

export interface HotRankResult {
    /** Base hot plus every weighted contribution; always finite. */
    score: number;
    /** The untouched base, kept so callers can fall back to it. */
    base: number;
    contributions: Partial<Record<HotSignalId, number>>;
}

/**
 * Blend pluggable signals onto an existing hot score. The base score is the
 * fallback: no evidence, a zero weight, or a non-finite input returns it
 * unchanged. Signals are summed in HOT_SIGNAL_IDS order so the result is
 * deterministic.
 */
function contributionFor(id: HotSignalId, signals: HotSignals, config: HotSignalConfig): number | undefined {
    const weight = config.weights[id];
    const raw = signals[id];
    if (!weight || !raw || !Number.isFinite(raw)) return undefined;
    const contribution = weight * raw;
    return Number.isFinite(contribution) ? contribution : undefined;
}

export function rankHot(
    baseHot: number,
    signals: HotSignals = {},
    config: HotSignalConfig = DEFAULT_HOT_SIGNAL_CONFIG,
): HotRankResult {
    const base = Number.isFinite(baseHot) ? baseHot : 0;
    const contributions: Partial<Record<HotSignalId, number>> = {};
    let delta = 0;
    for (const id of HOT_SIGNAL_IDS) {
        const contribution = contributionFor(id, signals, config);
        if (contribution === undefined) continue;
        contributions[id] = contribution;
        delta += contribution;
    }
    const blended = base + delta;
    const score = delta !== 0 && Number.isFinite(blended) ? blended : base;
    return { score, base, contributions };
}
