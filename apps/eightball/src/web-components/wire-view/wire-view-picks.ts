import type { SiloInterestContext } from '../../services/canonical/silo-context';
import {
    contextualizePage,
    fetchAggregatedContext,
    fetchInterestContext,
    weaveInto,
} from '../../services/canonical/silo-context';
import { fetchTopicSignals, siloBase, type SiloTopicSignal } from '../../services/canonical/silo-topics';
import { clampWeights, fetchSiloPicks, topHashtags } from '../../services/canonical/wire';
import type { CanonicalItem, NsfwFilter, PostFeedType, PostSort, Software, WireWeights } from '../../types';

const PERCENT = 100;
export const PICKS_MERGE_LIMIT = 20;
const PICKS_TERM_LIMIT = 8;

export interface WireParams {
    instance: string;
    feedType: PostFeedType;
    sort: PostSort;
    software: Software;
    nsfwFilter: NsfwFilter;
    auth: string;
}

export interface PicksSeams {
    fetchContext: ((token: string) => Promise<SiloInterestContext | null>) | null;
    fetchPicks: ((terms: string[]) => Promise<CanonicalItem[]>) | null;
    fetchSignals: ((token: string) => Promise<SiloTopicSignal[]>) | null;
}

export function wireParams(instance: string, software: Software, auth: string): WireParams {
    return {
        instance,
        feedType: 'All',
        sort: 'Hot',
        software,
        nsfwFilter: 'Include',
        auth,
    };
}

export function wireParamsKey(snapshot: WireParams): string {
    return [
        snapshot.instance,
        snapshot.feedType,
        snapshot.sort,
        snapshot.software,
        snapshot.nsfwFilter,
        snapshot.auth,
    ].join('|');
}

export { siloBase };

export async function loadSiloContext(
    fetchContext: PicksSeams['fetchContext'],
    token: string | null,
): Promise<SiloInterestContext | null> {
    if (fetchContext) return fetchContext(token ?? '');
    const base = siloBase();
    if (token) {
        const perUser = await fetchInterestContext(base, token);
        if (perUser) return perUser;
    }
    return fetchAggregatedContext(base);
}

export async function loadTopicSignals(
    fetchSignals: PicksSeams['fetchSignals'],
    token: string | null,
): Promise<SiloTopicSignal[]> {
    if (fetchSignals) return fetchSignals(token ?? '');
    if (!token) return [];
    return fetchTopicSignals(siloBase(), token);
}

export function picksTerms(context: SiloInterestContext | null, items: CanonicalItem[]): string[] {
    const fromContext = (context?.interests ?? [])
        .filter((node) => node.enabled && node.key)
        .map((node) => node.key)
        .slice(0, PICKS_TERM_LIMIT);
    return fromContext.length > 0 ? fromContext : topHashtags(items, PICKS_TERM_LIMIT);
}

export async function loadPicks(fetchPicks: PicksSeams['fetchPicks'], terms: string[]): Promise<CanonicalItem[]> {
    return fetchPicks ? fetchPicks(terms) : fetchSiloPicks(siloBase(), terms);
}

export function mergeTimesUpPicks(
    items: CanonicalItem[],
    freshPicks: CanonicalItem[],
    context: SiloInterestContext | null,
    salt: number,
    signedIn: boolean,
    weights: WireWeights | null,
    topicSignals: SiloTopicSignal[] = [],
): CanonicalItem[] {
    const contextualized = contextualizePage(freshPicks, context, salt, topicSignals);
    if (!signedIn || contextualized.length === 0) return weaveInto(items, contextualized);
    const effective = clampWeights(weights);
    const fedMixLimit = Math.max(1, Math.round(((PERCENT - effective.timesUp) / PERCENT) * PICKS_MERGE_LIMIT));
    const fed = items.slice(0, fedMixLimit);
    return weaveInto(contextualized, fed);
}
