// Mastodon read provider (B2): timelines as canonical items, fetched via
// the shared fediverse-client Mastodon-API timeline call (B3 extraction).
// Home needs an OAuth token (B3 supplies sign-in); public and local
// timelines work anonymously on most instances. Boosts unwrap to the
// original status with the booster named in extras. The shared client's
// MastodonApiError is rethrown as this app's ApiError so callers keep one
// error type and voice.
import { ApiError } from './lemmy';
import { MastodonApiError, fetchMastodonTimeline as fetchSharedTimeline } from 'fediverse-client';
import { fromMastodonStatus } from './canonical/canonical-item';
import type { CanonicalItem, MastodonStatusWire } from '../types';

export type { MastodonTimelineKind } from 'fediverse-client';

export interface MastodonTimelineQuery {
    instance: string;
    kind: import('fediverse-client').MastodonTimelineKind;
    limit: number;
    maxId?: string | null;
    auth?: string | null;
}

export interface MastodonTimelinePage {
    items: CanonicalItem[];
    nextMaxId: string | null;
}

type FetchImpl = typeof fetch;

function mapStatus(status: MastodonStatusWire, instance: string): CanonicalItem {
    const inner = status.reblog ?? status;
    const item = fromMastodonStatus(inner, instance);
    if (inner !== status) {
        item.extras['boostedBy'] = status.account?.acct ?? null;
        item.extras['boostedByUrl'] = status.account?.url ?? null;
    }
    return item;
}

/** One cursor page of a Mastodon timeline as canonical items. */
export async function fetchMastodonTimeline(
    query: MastodonTimelineQuery,
    fetchImpl: FetchImpl = fetch,
): Promise<MastodonTimelinePage> {
    let shared;
    try {
        shared = await fetchSharedTimeline(query, fetchImpl);
    } catch (error) {
        if (error instanceof MastodonApiError) throw new ApiError(error.message, error.status);
        throw error;
    }
    const items = shared.statuses.map((status) => mapStatus(status, query.instance));
    const page: MastodonTimelinePage = { items, nextMaxId: shared.nextMaxId };
    return page;
}
