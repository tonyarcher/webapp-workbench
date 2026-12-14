import { engagement, hashtagsOf, linkDomain } from './wire';
import type { CanonicalItem } from '../../types';

const SILO_TIMEOUT_MS = 10_000;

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
export function contextualizePage(items: CanonicalItem[], context: SiloInterestContext | null): CanonicalItem[] {
    if (!context) return [...items];
    const muted = new Set(context.mutedKeys.map(normalizeKey));
    const enabled = context.interests.filter((node) => node.enabled && node.key);
    return items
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
            const score = engagement(item) + Math.min(boost, MAX_AFFINITY_BOOST);
            return { item, index, score };
        })
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map((entry) => entry.item);
}

export function applyInterestContext(items: CanonicalItem[], context: SiloInterestContext | null): CanonicalItem[] {
    if (!context) return [...items];
    const muted = new Set(context.mutedKeys.map(normalizeKey));
    const scored = contextualizePage(items, context);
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
    return [...scored, ...seeds];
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
