// Mastodon read provider (B2): timelines as canonical items. Home needs an
// OAuth token (B3 supplies sign-in; the auth parameter already forwards
// one when present); public and local timelines work anonymously on most
// instances. Boosts unwrap to the original status with the booster named
// in extras. Errors keep the house voice: instance + endpoint named.
import { ApiError, apiGet } from './lemmy';
import { fromMastodonStatus } from './canonical/canonical-item';
import type { CanonicalItem, MastodonStatusWire } from '../types';

const HTTP_OK_RESPONSE = 200;
const HOME_TIMELINE_PATH = '/api/v1/timelines/home';
const PUBLIC_TIMELINE_PATH = '/api/v1/timelines/public';

export type MastodonTimelineKind = 'home' | 'public' | 'local';

export interface MastodonTimelineQuery {
    instance: string;
    kind: MastodonTimelineKind;
    limit: number;
    maxId?: string | null;
    auth?: string | null;
}

export interface MastodonTimelinePage {
    items: CanonicalItem[];
    nextMaxId: string | null;
}

type FetchImpl = typeof fetch;

function assertStatusArray(data: unknown, instance: string, path: string): MastodonStatusWire[] {
    if (!Array.isArray(data)) {
        throw new ApiError(`Unexpected response from ${instance} for ${path}`, HTTP_OK_RESPONSE);
    }
    return data as MastodonStatusWire[];
}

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
    const path = query.kind === 'home' ? HOME_TIMELINE_PATH : PUBLIC_TIMELINE_PATH;
    const params: Record<string, string | number | boolean | undefined> = { limit: query.limit };
    if (query.kind === 'local') params['local'] = true;
    if (query.maxId) params['max_id'] = query.maxId;
    const data = await apiGet(query.instance, path, params, fetchImpl, null, query.auth || undefined);
    const statuses = assertStatusArray(data, query.instance, path);
    const items = statuses.map((status) => mapStatus(status, query.instance));
    const last = statuses[statuses.length - 1];
    const page: MastodonTimelinePage = {
        items,
        nextMaxId: statuses.length === query.limit && last ? String(last.id) : null,
    };
    return page;
}
