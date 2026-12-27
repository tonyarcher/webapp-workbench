// Multi-source Sloup proxy: merges canonical items from an ordered source set
// (Lemmy/PieFed + Mastodon) into one stream using the existing provider fetchers
// and canonical adapters. Each source pages independently and fails in isolation;
// dedupe uses canonical id and canonical URL, and merged items are ordered by
// published time with a stable canonical-id tie-break. Pure and testable.
import type { CanonicalItem, NsfwFilter, PostFeedType, PostSort, Software } from '../types';
import { clientFilterPosts, fetchPostPage } from '../query/query-fetch';
import type { FilteredPostPage } from '../query/query-fetch';

export interface WireSource {
    id: string;
    instance: string;
    software: Software;
    auth: string;
    label: string;
}

export interface WireSourceState {
    cursor: number | string;
    exhausted: boolean;
    error: string | null;
}

export interface WireProxyParams {
    feedType: PostFeedType;
    sort: PostSort;
    nsfwFilter: NsfwFilter;
}

export interface WireProxyResult {
    items: CanonicalItem[];
    states: Record<string, WireSourceState>;
}

export type WirePageFetcher = (
    source: WireSource,
    params: WireProxyParams,
    cursor: number | string,
) => Promise<FilteredPostPage>;

const DEFAULT_PAGE_FETCHER: WirePageFetcher = (source, params, cursor) =>
    fetchPostPage(
        {
            instance: source.instance,
            software: source.software,
            auth: source.auth,
            feedType: params.feedType,
            sort: params.sort,
            nsfwFilter: params.nsfwFilter,
        },
        cursor,
    );

export function initialSourceStates(sources: WireSource[]): Record<string, WireSourceState> {
    const states: Record<string, WireSourceState> = {};
    for (const source of sources) {
        states[source.id] = {
            cursor: source.software === 'mastodon' ? '' : 1,
            exhausted: false,
            error: null,
        };
    }
    return states;
}

/** Deduplicates canonical items by ActivityPub id, canonical URL, then outbound link. */
export function dedupeCanonical(items: CanonicalItem[]): CanonicalItem[] {
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    const seenLinks = new Set<string>();
    const result: CanonicalItem[] = [];
    for (const item of items) {
        if (seenIds.has(item.canonicalId)) continue;
        if (item.canonicalUrl && seenUrls.has(item.canonicalUrl)) continue;
        if (item.linkUrl && seenLinks.has(item.linkUrl)) continue;
        seenIds.add(item.canonicalId);
        if (item.canonicalUrl) seenUrls.add(item.canonicalUrl);
        if (item.linkUrl) seenLinks.add(item.linkUrl);
        result.push(item);
    }
    return result;
}

/** Merges by published time descending, stable on canonical id; provenance stays on each item. */
export function mergeCanonical(items: CanonicalItem[]): CanonicalItem[] {
    const canonicalIds = new Set(items.map((item) => item.canonicalId));
    const ordered = [...items].sort((a, b) => {
        const aIsLink = a.linkUrl !== null && canonicalIds.has(a.linkUrl);
        const bIsLink = b.linkUrl !== null && canonicalIds.has(b.linkUrl);
        if (aIsLink !== bIsLink) return aIsLink ? 1 : -1;
        return 0;
    });
    return [...dedupeCanonical(ordered)].sort((a, b) => {
        const timeA = Date.parse(a.publishedAt) || 0;
        const timeB = Date.parse(b.publishedAt) || 0;
        if (timeA !== timeB) return timeB - timeA;
        return a.canonicalId.localeCompare(b.canonicalId);
    });
}

function nextCursor(
    result: FilteredPostPage,
    fallback: number | string,
    software: Software,
): number | string | undefined {
    if (result.nextCursor !== undefined) return result.nextCursor ?? undefined;
    const rawCount = result.rawCount ?? 0;
    if (rawCount === 0) return undefined;
    if (typeof fallback === 'number' || software !== 'mastodon') return Number(fallback) + 1;
    return undefined;
}

/**
 * Fetches one page from every non-exhausted source, keeping each source's
 * cursor and error independent. One failing source never blocks the others.
 */
export async function fetchProxyPage(
    sources: WireSource[],
    states: Record<string, WireSourceState>,
    params: WireProxyParams,
    fetcher: WirePageFetcher = DEFAULT_PAGE_FETCHER,
): Promise<WireProxyResult> {
    const nextStates: Record<string, WireSourceState> = { ...states };
    const collected: CanonicalItem[] = [];
    await Promise.all(
        sources.map(async (source) => {
            const state = states[source.id] ?? initialSourceStates([source])[source.id]!;
            if (state.exhausted) {
                nextStates[source.id] = state;
                return;
            }
            try {
                const page = await fetcher(source, params, state.cursor);
                const filtered = clientFilterPosts(page.items, params.nsfwFilter);
                collected.push(...filtered);
                const cursor = nextCursor(page, state.cursor, source.software);
                nextStates[source.id] = {
                    cursor: cursor ?? state.cursor,
                    exhausted: cursor === undefined,
                    error: null,
                };
            } catch (error) {
                nextStates[source.id] = {
                    ...state,
                    error: error instanceof Error ? error.message : String(error),
                };
            }
        }),
    );
    const result: WireProxyResult = { items: mergeCanonical(collected), states: nextStates };
    return result;
}

/** Default Sloup source set: configured primary instance plus optional extras. */
export function defaultWireSources(settings: { instance: string; software: Software; auth: string }): WireSource[] {
    if (!settings.instance) return [];
    const source: WireSource = {
        id: settings.instance,
        instance: settings.instance,
        software: settings.software,
        auth: settings.auth,
        label: `${settings.software} · ${settings.instance}`,
    };
    return [source];
}
