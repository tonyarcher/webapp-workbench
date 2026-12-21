import { engagement, hashtagsOf, itemsRelated, linkDomain } from './wire';
import type { CanonicalItem } from '../../types';

const SILO_TIMEOUT_MS = 10_000;
const CAPABILITIES_TIMEOUT_MS = 10_000;

export interface SiloCapabilities {
    service: string;
    apiVersions: number[];
    features: string[];
}

export async function fetchSiloCapabilities(
    siloBase: string,
    fetchImpl: typeof fetch = fetch,
): Promise<SiloCapabilities | null> {
    try {
        const response = await fetchImpl(`${siloBase.replace(/\/api$/, '')}/capabilities`, {
            signal: AbortSignal.timeout(CAPABILITIES_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        const data = (await response.json()) as SiloCapabilities;
        if (!data || !Array.isArray(data.features)) return null;
        return data;
    } catch {
        return null;
    }
}

export interface SiloInterestNode {
    kind: string;
    key: string;
    label: string;
    weight: number;
    enabled: boolean;
}

export interface SiloSourceRef {
    sourceKind: string;
    sourceId: string;
    url: string | null;
    title: string;
    publishedAt: string | null;
    score: number | null;
    reason: string | null;
    interestKey: string | null;
}

/** Per-user (signed-in) or aggregated (anon) Silo interest context (#598). */
export interface SiloInterestContext {
    builtAt?: string | null;
    interests: SiloInterestNode[];
    mutedKeys: string[];
    sourceRefs: SiloSourceRef[];
}

// Bounded affinity: at most this much engagement-equivalent a context
// match can add, so a hot federated post still outranks a weak match.
const AFFINITY_BOOST_PER_WEIGHT = 100;
const MAX_AFFINITY_WEIGHT = 3;
const MAX_AFFINITY_BOOST = MAX_AFFINITY_WEIGHT * AFFINITY_BOOST_PER_WEIGHT;

function normalizeKey(raw: string): string {
    return raw.trim().replace(/^#/, '').toLowerCase();
}

function itemKeys(item: CanonicalItem): Set<string> {
    const keys = hashtagsOf(item);
    keys.add(normalizeKey(item.instanceHost));
    const domain = linkDomain(item);
    if (domain) keys.add(normalizeKey(domain));
    if (item.group) keys.add(normalizeKey(item.group.name));
    return keys;
}

function sourceRefToCanonical(ref: SiloSourceRef): CanonicalItem {
    const canonicalUrl = ref.url ?? `silo-ref:${ref.sourceKind}:${ref.sourceId}`;
    const item: CanonicalItem = {
        canonicalId: canonicalUrl,
        canonicalUrl,
        software: 'unknown',
        instanceHost: 'times-up',
        author: { actorId: canonicalUrl, address: '', name: 'Times Up', displayName: null, avatarUrl: null },
        group: null,
        title: ref.title,
        bodyText: null,
        bodyHtml: null,
        contentWarning: null,
        sensitive: false,
        language: null,
        publishedAt: ref.publishedAt ?? '',
        editedAt: null,
        visibility: null,
        media: [],
        counts: { upvotes: ref.score ?? 0, downvotes: null, favourites: null, boosts: null, replies: 0 },
        linkUrl: ref.url,
        extras: {
            source: 'times-up',
            siloRefId: ref.sourceId,
            sourceKind: ref.sourceKind,
            reason: ref.reason ?? '',
            interestKey: ref.interestKey ?? '',
            score: ref.score ?? 0,
        },
    };
    return item;
}

/**
 * Applies Silo context as a deterministic additive input (#598): muted
 * keys veto, enabled interests add a bounded affinity boost to the
 * engagement order, and lane source refs are appended once as seeds.
 * Null context returns the list untouched.
 */
const HASH_MULTIPLIER = 2654435761;
const UINT32_RANGE = 4294967296;
const JIGGLE_BASE = 0.25;
const JIGGLE_RANGE = 1.5;
const HOOK_PICK_TOP_K = 5;

function hashSeed(salt: number, key: string): number {
    let hash = salt >>> 0;
    for (let i = 0; i < key.length; i++) {
        hash = Math.imul(hash ^ key.charCodeAt(i), HASH_MULTIPLIER);
    }
    let t = Math.imul(hash ^ (hash >>> 15), 1 | hash);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / UINT32_RANGE;
}

function authorKeyOf(item: CanonicalItem): string {
    return (item.author.address || item.author.name).toLowerCase();
}

/**
 * Orders one page as a story: a hook first, then a greedy chain that
 * prefers items related to the previous dispatch (group, hashtag,
 * domain, or mention), never repeating the previous author while an
 * alternative exists. A nonzero salt jiggles each score by a seeded
 * 0.5x-1.5x factor, so Home/refresh reorganizes the timeline while the
 * chain keeps consecutive posts telling one story. Mute veto and the
 * bounded affinity boost apply only when a context is present.
 */
export function contextualizePage(
    items: CanonicalItem[],
    context: SiloInterestContext | null,
    salt = 0,
): CanonicalItem[] {
    const muted = new Set((context?.mutedKeys ?? []).map(normalizeKey));
    const enabled = (context?.interests ?? []).filter((node) => node.enabled && node.key);
    const scored = items
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => ![...itemKeys(item)].some((key) => muted.has(key)))
        .map(({ item, index }) => {
            const keys = itemKeys(item);
            let boost = 0;
            for (const node of enabled) {
                if (keys.has(normalizeKey(node.key))) {
                    boost += Math.min(node.weight, MAX_AFFINITY_WEIGHT) * AFFINITY_BOOST_PER_WEIGHT;
                }
            }
            const jiggle = salt !== 0 ? JIGGLE_BASE + JIGGLE_RANGE * hashSeed(salt, item.canonicalId) : 1;
            const score = engagement(item) * jiggle + Math.min(boost, MAX_AFFINITY_BOOST);
            return { item, index, score };
        });
    if (scored.length <= 1) return scored.map((entry) => entry.item);
    const maxScore = Math.max(...scored.map((entry) => entry.score));
    const relationBonus = maxScore > 0 ? maxScore : 1;
    const remaining = [...scored];
    const ordered: CanonicalItem[] = [];
    const byScore = [...scored].sort((a, b) => b.score - a.score || a.index - b.index);
    const hookPool = byScore.slice(0, Math.min(HOOK_PICK_TOP_K, byScore.length));
    const hook = salt !== 0 ? hookPool[Math.floor(hashSeed(salt, 'hook') * hookPool.length)]! : hookPool[0]!;
    remaining.splice(remaining.indexOf(hook), 1);
    ordered.push(hook.item);
    while (remaining.length > 0) {
        const prev = ordered[ordered.length - 1]!;
        const authorDeduped = remaining.filter((entry) => authorKeyOf(entry.item) !== authorKeyOf(prev));
        const candidates = authorDeduped.length > 0 ? authorDeduped : remaining;
        let best = candidates[0]!;
        let bestScore = -Infinity;
        for (const entry of candidates) {
            const candidateScore = entry.score + (itemsRelated(entry.item, prev) ? relationBonus : 0);
            if (candidateScore > bestScore) {
                bestScore = candidateScore;
                best = entry;
            }
        }
        remaining.splice(remaining.indexOf(best), 1);
        ordered.push(best.item);
    }
    return ordered;
}

const WEAVE_FIRST_SLOT = 3;
const WEAVE_EVERY = 4;

/** Inserts items into a story-ordered list every few slots, so a whole
 * source (Times Up picks, lane seeds) stays visible instead of being
 * buried by raw-score ordering. */
export function weaveInto(base: CanonicalItem[], inserts: CanonicalItem[]): CanonicalItem[] {
    const merged = [...base];
    let slot = WEAVE_FIRST_SLOT;
    for (const item of inserts) {
        merged.splice(Math.min(slot, merged.length), 0, item);
        slot += WEAVE_EVERY;
    }
    return merged;
}

export function applyInterestContext(
    items: CanonicalItem[],
    context: SiloInterestContext | null,
    salt = 0,
): CanonicalItem[] {
    if (!context) return contextualizePage(items, null, salt);
    const muted = new Set(context.mutedKeys.map(normalizeKey));
    const scored = contextualizePage(items, context, salt);
    // Seen includes muted items too, so a same-URL seed cannot resurrect
    // a story the mute veto just removed.
    const seen = new Set(items.map((item) => item.canonicalId));
    const seeds: CanonicalItem[] = [];
    const refs = [...context.sourceRefs].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    for (const ref of refs) {
        if (ref.interestKey && muted.has(normalizeKey(ref.interestKey))) continue;
        const seed = sourceRefToCanonical(ref);
        if ([...itemKeys(seed)].some((key) => muted.has(key))) continue;
        if (seen.has(seed.canonicalId)) continue;
        seen.add(seed.canonicalId);
        seeds.push(seed);
    }
    return weaveInto(scored, seeds);
}

function parseInterestContext(data: unknown): SiloInterestContext | null {
    if (typeof data !== 'object' || data === null) return null;
    const record = data as Record<string, unknown>;
    const interests = Array.isArray(record['interests'])
        ? record['interests']
              .filter((entry) => typeof entry === 'object' && entry !== null)
              .map((entry) => {
                  const node = entry as Record<string, unknown>;
                  return {
                      kind: String(node['kind'] ?? ''),
                      key: String(node['key'] ?? ''),
                      label: String(node['label'] ?? ''),
                      weight: typeof node['weight'] === 'number' ? node['weight'] : 1,
                      enabled: node['enabled'] !== false,
                  };
              })
        : [];
    const mutedKeys = Array.isArray(record['mutedKeys'])
        ? record['mutedKeys'].filter((entry): entry is string => typeof entry === 'string')
        : [];
    const sourceRefs = Array.isArray(record['sourceRefs'])
        ? record['sourceRefs']
              .filter((entry) => typeof entry === 'object' && entry !== null)
              .map((entry) => {
                  const ref = entry as Record<string, unknown>;
                  return {
                      sourceKind: String(ref['sourceKind'] ?? ''),
                      sourceId: String(ref['sourceId'] ?? ''),
                      url: typeof ref['url'] === 'string' ? ref['url'] : null,
                      title: String(ref['title'] ?? ''),
                      publishedAt: typeof ref['publishedAt'] === 'string' ? ref['publishedAt'] : null,
                      score: typeof ref['score'] === 'number' ? ref['score'] : null,
                      reason: typeof ref['reason'] === 'string' ? ref['reason'] : null,
                      interestKey: typeof ref['interestKey'] === 'string' ? ref['interestKey'] : null,
                  };
              })
        : [];
    return { interests, mutedKeys, sourceRefs };
}

async function fetchContext(
    url: string,
    token: string,
    needsAuth: boolean,
    fetchImpl: typeof fetch,
): Promise<SiloInterestContext | null> {
    if (needsAuth && !token) return null;
    try {
        const headers: Record<string, string> = { 'X-Api-Version': '1', Accept: 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const response = await fetchImpl(url, {
            headers,
            signal: AbortSignal.timeout(SILO_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        return parseInterestContext((await response.json()) as unknown);
    } catch {
        return null;
    }
}

/** Signed-in per-user context from Silo; null when anon or unavailable. */
export async function fetchInterestContext(
    base: string,
    token: string,
    fetchImpl: typeof fetch = fetch,
): Promise<SiloInterestContext | null> {
    return fetchContext(`${base}/users/me/interest-context`, token, true, fetchImpl);
}

/** Aggregated all-readers context from Silo for anon readers. */
export async function fetchAggregatedContext(
    base: string,
    fetchImpl: typeof fetch = fetch,
    token = '',
): Promise<SiloInterestContext | null> {
    return fetchContext(`${base}/interests/aggregated`, token, false, fetchImpl);
}
