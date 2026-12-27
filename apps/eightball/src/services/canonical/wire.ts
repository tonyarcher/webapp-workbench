// The Wire dealer (W1, adapting #290 to fediverse posts): a pull deals
// a finite hand of canonical items — condensed to at most 140 characters —
// ordered by the Sam arc (hook, counter, reaction, evidence, escalation,
// open loop) so consecutive dispatches relate to each other and read as one
// escalating story. Pure and seeded: same pool + same seed = same hand.
import { primaryMediaUrl } from './canonical-item';
import { DEFAULT_WIRE_WEIGHTS } from '../../types';
import type { CanonicalItem, WireWeights } from '../../types';

const MAX_CONDENSED_LENGTH = 140;
const ELLIPSIS = '…';
const HAND_MIN = 5;
const HAND_MAX = 9;
const PERCENT = 100;
const TIMES_UP_MIX_BASE = 0.5;
const RELATION_TERM = 100;
const HOOK_RELATION_TERM = 50;
const EVIDENCE_TERM = 40;
const SENTENCE_END = /[.!?]["')\]]*$/;
// mulberry32 constants: odd increment and the 2^32 range for [0,1) output.
const MULBERRY_INCREMENT = 0x6d2b79f5;
const UINT32_RANGE = 4294967296;
const EVIDENCE_SLOT_INDEX = 3;
const NEUTRAL_RANK = 0.5;
// Jev continuation probability (0-1) scaled onto the engagement axis.
const JEV_BOOST_SCALE = 1000;
// Source mix preference for multi-account hands: Mastodon leads, Times Up
// contributes a few stories, Lemmy/PieFed stay present but smaller.
const SOURCE_MIX_BOOST = 300;
const SOURCE_MIX_QUOTA = 0.65;
const SOURCE_MIX_TARGETS: Record<string, number> = {
    mastodon: 0.65,
    threadiverse: 0.2,
};

function sourceMixKey(item: CanonicalItem): string {
    if (isTimesUpItem(item)) return 'times-up';
    if (item.software === 'lemmy' || item.software === 'piefed') return 'threadiverse';
    return item.software;
}

/**
 * First sentence by whitespace tokens: a terminator only counts at a token
 * end, so dots inside URLs ("https://example.com/path") never cut the line.
 */
function firstSentence(text: string): string {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const parts: string[] = [];
    for (const word of words) {
        parts.push(word);
        if (SENTENCE_END.test(word)) break;
    }
    return parts.join(' ');
}

/** The ≤140-char dispatch line: title first, else the first sentence, trimmed at a word boundary. */
export function condenseItem(item: CanonicalItem): string {
    const source =
        item.title?.trim() ||
        firstSentence(item.bodyText ?? '') ||
        item.contentWarning?.trim() ||
        (item.media.length > 0 ? 'Media post' : '');
    const collapsed = source.replace(/\s+/g, ' ').trim();
    if (collapsed.length <= MAX_CONDENSED_LENGTH) return collapsed;
    const cut = collapsed.slice(0, MAX_CONDENSED_LENGTH - ELLIPSIS.length);
    const lastSpace = cut.lastIndexOf(' ');
    const base = lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
    return `${base}${ELLIPSIS}`;
}

/** mulberry32: tiny deterministic PRNG so a seed deals the same hand every time. */
function mulberry32(seed: number): () => number {
    let state = seed >>> 0 || 1;
    return () => {
        state = (state + MULBERRY_INCREMENT) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / UINT32_RANGE;
    };
}

export function engagement(item: CanonicalItem): number {
    const jevScore = item.extras['jevScore'];
    const jevBoost = typeof jevScore === 'number' && Number.isFinite(jevScore) ? jevScore * JEV_BOOST_SCALE : 0;
    const score = item.extras['score'];
    const base =
        typeof score === 'number'
            ? score
            : (item.counts.upvotes ?? item.counts.favourites ?? 0) -
              (item.counts.downvotes ?? 0) +
              (item.counts.boosts ?? 0);
    return base + jevBoost;
}

function authorKey(item: CanonicalItem): string {
    return (item.author.address || item.author.name).toLowerCase();
}

export function hashtagsOf(item: CanonicalItem): Set<string> {
    const tags = new Set<string>();
    const extrasTags = item.extras['tags'];
    if (Array.isArray(extrasTags)) {
        for (const tag of extrasTags) {
            if (typeof tag === 'object' && tag !== null) {
                const name = (tag as Record<string, unknown>)['name'];
                if (typeof name === 'string') tags.add(name.toLowerCase());
            }
        }
    }
    const text = `${item.title ?? ''} ${item.bodyText ?? ''}`;
    for (const match of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
        if (match[1]) tags.add(match[1].toLowerCase());
    }
    return tags;
}

/** Most frequent hashtags across the pool, for Silo picks terms. */
export function topHashtags(items: CanonicalItem[], limit: number): string[] {
    const counts = new Map<string, number>();
    for (const item of items) {
        for (const tag of hashtagsOf(item)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([tag]) => tag);
}

function mentionsOf(item: CanonicalItem): Set<string> {
    const mentions = new Set<string>();
    const extrasMentions = item.extras['mentions'];
    if (Array.isArray(extrasMentions)) {
        for (const mention of extrasMentions) {
            if (typeof mention === 'object' && mention !== null) {
                const acct = (mention as Record<string, unknown>)['acct'];
                if (typeof acct === 'string') mentions.add(acct.toLowerCase());
            }
        }
    }
    return mentions;
}

export function linkDomain(item: CanonicalItem): string | null {
    const url = primaryMediaUrl(item);
    if (!url) return null;
    try {
        return new URL(url).hostname.toLowerCase();
    } catch {
        return null;
    }
}

function intersects(a: Set<string>, b: Set<string>): boolean {
    for (const value of a) if (b.has(value)) return true;
    return false;
}

/** Relation edges the arc is built from: group, hashtag, link domain, or a mention of the other author. */
export function itemsRelated(a: CanonicalItem, b: CanonicalItem): boolean {
    if (a.group?.actorId && b.group?.actorId && a.group.actorId === b.group.actorId) return true;
    if (intersects(hashtagsOf(a), hashtagsOf(b))) return true;
    const domainA = linkDomain(a);
    const domainB = linkDomain(b);
    if (domainA && domainA === domainB) return true;
    if (mentionsOf(a).has(authorKey(b)) || mentionsOf(b).has(authorKey(a))) return true;
    return false;
}

function hasEvidence(item: CanonicalItem): boolean {
    if (item.media.length > 0 || item.linkUrl) return true;
    return /\d/.test(`${item.title ?? ''} ${item.bodyText ?? ''}`);
}

/** Named slider presets (W2); Balanced is the default policy. */
export const WIRE_PRESETS: { name: string; weights: WireWeights }[] = [
    { name: 'Balanced', weights: { ...DEFAULT_WIRE_WEIGHTS } },
    {
        name: 'Breaking',
        weights: { timesUp: 80, hotness: 85, recency: 85, storyFlow: 40, chaos: 20, handSize: 7 },
    },
    {
        name: 'Story arc',
        weights: { timesUp: 70, hotness: 40, recency: 30, storyFlow: 95, chaos: 15, handSize: 9 },
    },
    {
        name: 'Deep cuts',
        weights: { timesUp: 50, hotness: 30, recency: 5, storyFlow: 70, chaos: 60, handSize: 9 },
    },
    {
        name: 'Times-Up-heavy',
        weights: { timesUp: 100, hotness: 50, recency: 60, storyFlow: 60, chaos: 25, handSize: 7 },
    },
];

/** The preset name matching these weights exactly, or 'Custom'. */
export function wirePresetName(weights: WireWeights | undefined | null): string {
    const resolved = weights ?? DEFAULT_WIRE_WEIGHTS;
    for (const preset of WIRE_PRESETS) {
        const w = preset.weights;
        if (
            w.timesUp === resolved.timesUp &&
            w.hotness === resolved.hotness &&
            w.recency === resolved.recency &&
            w.storyFlow === resolved.storyFlow &&
            w.chaos === resolved.chaos &&
            w.handSize === resolved.handSize
        ) {
            return preset.name;
        }
    }
    return 'Custom';
}

/** Times Up items enter the pool tagged by the Silo mapper below. */
export function isTimesUpItem(item: CanonicalItem): boolean {
    return item.extras['source'] === 'times-up';
}

export function clampWeights(value: WireWeights | undefined | null): WireWeights {
    const resolved: WireWeights = { ...DEFAULT_WIRE_WEIGHTS };
    if (!value || typeof value !== 'object') return resolved;
    for (const key of ['timesUp', 'hotness', 'recency', 'storyFlow', 'chaos', 'handSize'] as const) {
        const raw = value[key];
        const min = key === 'handSize' ? HAND_MIN : 0;
        const max = key === 'handSize' ? HAND_MAX : PERCENT;
        if (typeof raw === 'number' && Number.isFinite(raw)) {
            resolved[key] = Math.min(max, Math.max(min, Math.round(raw)));
        }
    }
    return resolved;
}

/**
 * Deals one hand from the pool by weighted score (W2 sliders): relation to
 * the previous card and the hook (story flow), engagement and recency
 * percentiles (hotness/recency), Times Up provenance, and seeded chaos.
 * Never the same author twice in a row while an alternative exists, never
 * a repeat within the hand. Same pool + seed + weights = same hand.
 */
export function dealWireHand(pool: CanonicalItem[], seed: number, weightsArg?: WireWeights | null): CanonicalItem[] {
    const weights = clampWeights(weightsArg);
    const rand = mulberry32(seed);
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    const eligible: CanonicalItem[] = [];
    for (const item of pool) {
        if (seenIds.has(item.canonicalId)) continue;
        const urlKey = item.canonicalUrl;
        if (urlKey && seenUrls.has(urlKey)) continue;
        seenIds.add(item.canonicalId);
        if (urlKey) seenUrls.add(urlKey);
        if (condenseItem(item)) eligible.push(item);
    }
    if (eligible.length === 0) return [];

    // Pool-relative percentiles keep weights comparable across instances
    // whose engagement scales differ by orders of magnitude.
    const byEngagement = [...eligible].sort((a, b) => engagement(a) - engagement(b));
    const engPercentile = new Map<string, number>();
    byEngagement.forEach((item, index) => {
        engPercentile.set(item.canonicalId, byEngagement.length <= 1 ? 1 : index / (byEngagement.length - 1));
    });
    const times = eligible.map((item) => Date.parse(item.publishedAt) || 0);
    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const recencyOf = (item: CanonicalItem): number => {
        if (maxTime <= minTime) return NEUTRAL_RANK;
        return ((Date.parse(item.publishedAt) || 0) - minTime) / (maxTime - minTime);
    };

    const baseScore = (item: CanonicalItem): number => {
        let base = (weights.hotness / PERCENT) * RELATION_TERM * (engPercentile.get(item.canonicalId) ?? 0);
        base += (weights.recency / PERCENT) * RELATION_TERM * recencyOf(item);
        if (isTimesUpItem(item)) base += (weights.timesUp / PERCENT) * RELATION_TERM;
        return base;
    };

    const maxBase = Math.max(...eligible.map(baseScore));
    const storyRelationTerm = Math.max(0, maxBase) * SOURCE_MIX_QUOTA;
    const ranked = [...eligible].sort((a, b) => baseScore(b) - baseScore(a));
    const handSize = Math.min(eligible.length, weights.handSize);
    const hand: CanonicalItem[] = [];
    const used = new Set<string>();
    const hook = ranked[0]!;
    hand.push(hook);
    used.add(hook.canonicalId);

    while (hand.length < handSize) {
        const prev = hand[hand.length - 1]!;
        let candidates = ranked.filter((item) => !used.has(item.canonicalId) && authorKey(item) !== authorKey(prev));
        if (candidates.length === 0) candidates = ranked.filter((item) => !used.has(item.canonicalId));
        if (candidates.length === 0) break;
        const sourceCounts = new Map<string, number>();
        for (const dealt of hand) {
            const key = sourceMixKey(dealt);
            sourceCounts.set(key, (sourceCounts.get(key) ?? 0) + 1);
        }
        // Stronger Times Up setting relaxes its quota so the preset stays "heavy".
        const mixScale = weights.timesUp >= PERCENT ? 0 : 1;
        const timesUpTarget = (weights.timesUp / PERCENT) * TIMES_UP_MIX_BASE;
        let best: CanonicalItem | null = null;
        let bestScore = -Infinity;
        for (const candidate of candidates) {
            let candidateScore = baseScore(candidate) + (weights.chaos / PERCENT) * 10 * rand();
            const mix = sourceMixKey(candidate);
            const target = mix === 'times-up' ? timesUpTarget : (SOURCE_MIX_TARGETS[mix] ?? 0);
            const usedInMix = sourceCounts.get(mix) ?? 0;
            const expected = target * handSize;
            const mixBoost = SOURCE_MIX_BOOST * mixScale;
            if (expected > 0 && usedInMix < expected) {
                candidateScore += mixBoost * Math.min(1, (expected - usedInMix) / expected + SOURCE_MIX_QUOTA);
            } else if (usedInMix >= expected) {
                candidateScore -= mixBoost * (usedInMix - expected + 1);
            }
            if (itemsRelated(candidate, prev)) candidateScore += (weights.storyFlow / PERCENT) * storyRelationTerm;
            if (hand.length === 1 && itemsRelated(candidate, hook)) {
                candidateScore += (weights.storyFlow / PERCENT) * HOOK_RELATION_TERM;
            }
            if (hand.length === EVIDENCE_SLOT_INDEX && hasEvidence(candidate)) {
                candidateScore += (weights.storyFlow / PERCENT) * EVIDENCE_TERM;
            }
            if (candidateScore > bestScore) {
                bestScore = candidateScore;
                best = candidate;
            }
        }
        if (!best) break;
        hand.push(best);
        used.add(best.canonicalId);
    }
    return hand;
}

// ---- Silo (Times Up metadata) pool source ----

/** Article wire shape from silo-api GET /articles/recent (metadata pulled to Silo). */
export interface SiloArticleWire {
    id: string;
    title: string;
    link: string | null;
    domain: string | null;
    author: string | null;
    summary: string | null;
    excerpt: string | null;
    image: string | null;
    canonicalUrl: string | null;
    sourceUrl: string | null;
    comments: number | null;
    publishedAt: string;
}

const SILO_PICKS_LIMIT = 100;
const SILO_PICKS_PER_FEED_CAP = 2;
export const PICKS_TERM_LIMIT = 8;
const SILO_TIMEOUT_MS = 10_000;

/** Source brand from a feed domain: airbus.com -> Airbus, www.bbc.co.uk -> Bbc. */
export function brandFromDomain(domain: string | null | undefined): string | null {
    if (!domain) return null;
    const host = domain
        .trim()
        .toLowerCase()
        .replace(/^www\./, '');
    const first = host.split('.')[0] ?? '';
    if (!first) return null;
    return first.charAt(0).toUpperCase() + first.slice(1);
}

/** Maps one Silo article onto a canonical item tagged as Times Up-sourced. */
export function siloArticleToCanonical(article: SiloArticleWire): CanonicalItem {
    // Silo canonicalUrls are often scheme-less ("domain/path"); prefer the
    // full link so canonical/open-original URLs stay navigable.
    const canonicalUrl =
        article.canonicalUrl && /^https?:/ //.test(article.canonicalUrl)
            ? article.canonicalUrl
            : (article.link ?? article.canonicalUrl ?? `silo:${article.id}`);
    const item: CanonicalItem = {
        canonicalId: canonicalUrl,
        canonicalUrl,
        software: 'unknown',
        instanceHost: article.domain ?? 'times-up',
        author: {
            actorId: canonicalUrl,
            address: article.domain ?? '',
            name: brandFromDomain(article.domain) ?? article.author ?? 'Times Up',
            displayName: brandFromDomain(article.domain),
            avatarUrl: null,
        },
        group: null,
        title: article.title,
        bodyText: article.summary ?? article.excerpt,
        bodyHtml: null,
        contentWarning: null,
        sensitive: false,
        language: null,
        publishedAt: article.publishedAt,
        editedAt: null,
        visibility: null,
        media: article.image
            ? [
                  {
                      kind: 'image',
                      url: article.image,
                      urls: [article.image],
                      altText: null,
                      sensitive: false,
                      poll: null,
                  },
              ]
            : [],
        counts: {
            upvotes: article.comments ?? 0,
            downvotes: null,
            favourites: null,
            boosts: null,
            replies: article.comments ?? 0,
        },
        linkUrl: article.link,
        extras: { source: 'times-up', siloId: article.id, score: article.comments ?? 0 },
    };
    return item;
}

interface PickReasonWire {
    code: string;
    value?: string | null;
}

interface SiloPickWire extends SiloArticleWire {
    matchedTerms?: string[];
    reason?: string;
    reasons?: PickReasonWire[];
    score?: number;
}

/**
 * Fetches ranked Times Up picks from Silo (deterministic recency + term
 * overlap scoring copied from Times Up's SourcePickService). Any failure
 * yields an empty slice — the hand just deals from the fediverse pool.
 */
export async function fetchSiloPicks(
    base: string,
    terms: string[],
    fetchImpl: typeof fetch = fetch,
): Promise<CanonicalItem[]> {
    try {
        const params = new URLSearchParams({
            limit: String(SILO_PICKS_LIMIT),
            perFeedCap: String(SILO_PICKS_PER_FEED_CAP),
        });
        for (const term of terms.slice(0, PICKS_TERM_LIMIT)) params.append('terms', term);
        const response = await fetchImpl(`${base}/articles/picks?${params.toString()}`, {
            headers: { 'X-Api-Version': '1', Accept: 'application/json' },
            signal: AbortSignal.timeout(SILO_TIMEOUT_MS),
        });
        if (!response.ok) return [];
        const data = (await response.json()) as unknown;
        if (!Array.isArray(data)) return [];
        const items = data.map((entry) => {
            const pick = entry as SiloPickWire;
            const item = siloArticleToCanonical(pick);
            if (Array.isArray(pick.matchedTerms)) item.extras['matchedTerms'] = pick.matchedTerms;
            if (typeof pick.reason === 'string') item.extras['pickReason'] = pick.reason;
            if (Array.isArray(pick.reasons)) item.extras['pickReasons'] = pick.reasons;
            if (typeof pick.score === 'number') item.extras['pickScore'] = pick.score;
            return item;
        });
        return items;
    } catch {
        return [];
    }
}
