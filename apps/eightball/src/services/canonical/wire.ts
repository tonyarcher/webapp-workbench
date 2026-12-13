// The Wire dealer (W1, adapting #290 to the fediverse corpus): a pull deals
// a finite hand of canonical items — condensed to at most 140 characters —
// ordered by the Sam arc (hook, counter, reaction, evidence, escalation,
// open loop) so consecutive dispatches relate to each other and read as one
// escalating story. Pure and seeded: same pool + same seed = same hand.
import { primaryMediaUrl } from './canonical-item';
import type { CanonicalItem } from '../../types';

const MAX_CONDENSED_LENGTH = 140;
const ELLIPSIS = '…';
const HAND_MIN = 5;
const HAND_SIZE_SPAN = 5;
const RELATION_WEIGHT = 100;
const HOOK_RELATION_WEIGHT = 50;
const EVIDENCE_WEIGHT = 40;
const ENGAGEMENT_WEIGHT = 0.01;
const JITTER_WEIGHT = 5;
const SENTENCE_END = /[.!?]["')\]]*$/;
// mulberry32 constants: odd increment and the 2^32 range for [0,1) output.
const MULBERRY_INCREMENT = 0x6d2b79f5;
const UINT32_RANGE = 4294967296;
const EVIDENCE_SLOT_INDEX = 3;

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

function engagement(item: CanonicalItem): number {
    const score = item.extras['score'];
    if (typeof score === 'number') return score;
    return (
        (item.counts.upvotes ?? item.counts.favourites ?? 0) - (item.counts.downvotes ?? 0) + (item.counts.boosts ?? 0)
    );
}

function authorKey(item: CanonicalItem): string {
    return (item.author.address || item.author.name).toLowerCase();
}

function hashtagsOf(item: CanonicalItem): Set<string> {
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

function linkDomain(item: CanonicalItem): string | null {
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

/**
 * Deals one hand from the pool. Arc-ordered by relation to the previous card
 * (and to the hook on the counter slot), never the same author twice in a
 * row while an alternative exists, never a repeat within the hand.
 */
export function dealWireHand(pool: CanonicalItem[], seed: number): CanonicalItem[] {
    const rand = mulberry32(seed);
    const seenIds = new Set<string>();
    const eligible: CanonicalItem[] = [];
    for (const item of pool) {
        if (seenIds.has(item.canonicalId)) continue;
        seenIds.add(item.canonicalId);
        if (condenseItem(item)) eligible.push(item);
    }
    if (eligible.length === 0) return [];

    const ranked = eligible
        .map((item) => ({ item, engagement: engagement(item), jitter: rand() }))
        .sort((a, b) => b.engagement - a.engagement || a.jitter - b.jitter)
        .map((entry) => entry.item);

    const handSize = Math.min(eligible.length, HAND_MIN + Math.floor(rand() * HAND_SIZE_SPAN));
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
        let best: CanonicalItem | null = null;
        let bestScore = -Infinity;
        for (const candidate of candidates) {
            let candidateScore = engagement(candidate) * ENGAGEMENT_WEIGHT + rand() * JITTER_WEIGHT;
            if (itemsRelated(candidate, prev)) candidateScore += RELATION_WEIGHT;
            if (hand.length === 1 && itemsRelated(candidate, hook)) candidateScore += HOOK_RELATION_WEIGHT;
            if (hand.length === EVIDENCE_SLOT_INDEX && hasEvidence(candidate)) candidateScore += EVIDENCE_WEIGHT;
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
