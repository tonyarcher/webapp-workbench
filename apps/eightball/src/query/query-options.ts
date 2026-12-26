import { loadSettings } from '../db/settings';
import { getAuth, listAuthSessions } from '../db/auth';
import type { } from '../db/auth';
import { getRegistryCache, putRegistryCache } from '../db/registry';
import { listServers } from '../db/servers';
import type {
    CommunitySort,
    FeedType,
    NsfwFilter,
    PostFeedType,
    PostSort,
    Software,
} from '../types';
import {
    authKey,
    authSessionsKey,
    communitiesKey,
    communityKey,
    communityPostsKey,
    popularServersKey,
    postsKey,
    serversKey,
    settingsKey,
    siteKey,
} from './query-keys';
import { fetchCommunitiesPage, fetchCommunityPostsPage, fetchPostPage, nextPostPage } from './query-fetch';
import type { FilteredPostPage, PostsQueryParams } from './query-fetch';
import { fetchRegistryPopular, mergePopular, POPULAR_SERVERS, REGISTRY_TTL_MS } from '../services/registry';
import { fetchCommunity } from '../services/lemmy';
import { probeInstanceSite } from '../services/probe';
import { fetchPiefedCommunity } from '../services/piefed';

const SITE_STALE_TIME_MS = 300_000;

// ---- query options ----

export function settingsQuery(): any {
    return { queryKey: settingsKey, queryFn: () => loadSettings(), staleTime: Infinity };
}

export function siteQuery(instance: string): any {
    return { queryKey: siteKey(instance), queryFn: () => probeInstanceSite(instance), staleTime: SITE_STALE_TIME_MS };
}

/** Per-instance login session; null when anonymous. Sessions never expire in cache. */
export function authQuery(instance: string): any {
    return { queryKey: authKey(instance), queryFn: () => getAuth(instance), staleTime: Infinity };
}

/** Every saved login session, keyed by host — used to mark which servers have accounts. */
export function authSessionsQuery(): any {
    return { queryKey: authSessionsKey, queryFn: () => listAuthSessions(), staleTime: Infinity };
}

/** Servers the user has connected to, most-recently-used first. */
export function serversQuery(): any {
    return {
        queryKey: serversKey,
        queryFn: async () => {
            const servers = await listServers();
            return [...servers].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
        },
        staleTime: Infinity,
    };
}

/** Popular servers = live lemmy registry (24h cached) merged over the bundled list. */
export function popularServersQuery(): any {
    return {
        queryKey: popularServersKey,
        queryFn: async () => {
            const cached = await getRegistryCache(REGISTRY_TTL_MS);
            if (cached) return mergePopular(POPULAR_SERVERS, cached);
            const registry = await fetchRegistryPopular();
            if (registry.length) void putRegistryCache(registry).catch(() => {});
            return mergePopular(POPULAR_SERVERS, registry);
        },
        staleTime: REGISTRY_TTL_MS,
    };
}

export function communityQuery(
    instance: string,
    communityId: number,
    software: Software,
): any {
    return {
        queryKey: communityKey(instance, communityId, software),
        queryFn: () =>
            software === 'piefed' ? fetchPiefedCommunity(instance, communityId) : fetchCommunity(instance, communityId),
        staleTime: 60_000,
    };
}

type InfinitePostsOptions = any;

export function postsInfiniteQuery(
    instance: string,
    feedType: PostFeedType,
    sort: PostSort,
    software: Software,
    nsfwFilter: NsfwFilter,
    auth: string,
): InfinitePostsOptions {
    const params: PostsQueryParams = { instance, feedType, sort, software, nsfwFilter, auth };
    return {
        queryKey: postsKey(instance, feedType, sort, nsfwFilter, software, auth),
        initialPageParam: software === 'mastodon' ? '' : 1,
        queryFn: async ({ pageParam }: { pageParam: any }) => fetchPostPage(params, pageParam),
        // Mastodon pages carry a cursor; numeric providers page by number.
        // rawCount fallback to posts.length covers hydrated pages.
        getNextPageParam: (lastPage: any) => {
            const nextCursor = (lastPage as FilteredPostPage).nextCursor;
            return nextCursor === undefined ? nextPostPage(lastPage) : (nextCursor ?? undefined);
        },
        staleTime: 30_000,
    };
}

export function communityPostsInfiniteQuery(
    instance: string,
    communityId: number,
    sort: PostSort,
    software: Software,
    nsfwFilter: NsfwFilter,
    auth: string,
): InfinitePostsOptions {
    return {
        queryKey: communityPostsKey(instance, communityId, sort, nsfwFilter, software, auth),
        initialPageParam: 1,
        queryFn: ({ pageParam }: { pageParam: any }) =>
            fetchCommunityPostsPage(
                instance,
                communityId,
                sort,
                software,
                nsfwFilter,
                auth,
                typeof pageParam === 'number' ? pageParam : 1,
            ),
        getNextPageParam: nextPostPage,
        staleTime: 30_000,
    };
}

type InfiniteCommunitiesOptions = any;

export function communitiesInfiniteQuery(
    instance: string,
    type: FeedType,
    sort: CommunitySort,
    search: string,
    software: Software,
    nsfwFilter: NsfwFilter,
    auth: string,
): InfiniteCommunitiesOptions {
    return {
        queryKey: communitiesKey(instance, type, sort, search, nsfwFilter, software, auth),
        initialPageParam: 1,
        queryFn: ({ pageParam }: { pageParam: any }) =>
            fetchCommunitiesPage(instance, type, sort, search, software, nsfwFilter, auth, pageParam),
        getNextPageParam: (lastPage: any) => (lastPage.communities.length > 0 ? lastPage.page + 1 : undefined),
        staleTime: 30_000,
    };
}
