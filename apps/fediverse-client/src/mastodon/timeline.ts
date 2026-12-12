// Mastodon-API timeline fetch: raw statuses plus the max_id cursor.
// Mapping wire statuses into an app's own item model is the consumer's job.
import { HTTP_OK_STATUS, MastodonApiError, mastodonGet } from './http';
import type { FetchImpl } from './http';
import type { MastodonStatusWire } from './types';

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
    statuses: MastodonStatusWire[];
    nextMaxId: string | null;
}

function assertStatusArray(data: unknown, instance: string, path: string): MastodonStatusWire[] {
    if (!Array.isArray(data)) {
        throw new MastodonApiError(`Unexpected response from ${instance} for ${path}`, HTTP_OK_STATUS);
    }
    return data as MastodonStatusWire[];
}

/** One cursor page of a Mastodon-API timeline as raw wire statuses. */
export async function fetchMastodonTimeline(
    query: MastodonTimelineQuery,
    fetchImpl: FetchImpl = fetch,
): Promise<MastodonTimelinePage> {
    const path = query.kind === 'home' ? HOME_TIMELINE_PATH : PUBLIC_TIMELINE_PATH;
    const params: Record<string, string | number | boolean | undefined> = { limit: query.limit };
    if (query.kind === 'local') params['local'] = true;
    if (query.maxId) params['max_id'] = query.maxId;
    const data = await mastodonGet(query.instance, path, params, fetchImpl, query.auth || undefined);
    const statuses = assertStatusArray(data, query.instance, path);
    const last = statuses[statuses.length - 1];
    const page: MastodonTimelinePage = {
        statuses,
        nextMaxId: statuses.length === query.limit && last ? String(last.id) : null,
    };
    return page;
}
