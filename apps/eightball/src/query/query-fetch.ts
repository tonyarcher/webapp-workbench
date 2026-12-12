import { PAGE_SIZE } from '../types';
import type {
    CommunityPage,
    CommunitySort,
    FeedType,
    LemmyPost,
    NsfwFilter,
    PostFeedType,
    PostPage,
    PostSort,
    Software,
} from '../types';
import { putCommunitiesCache, putPostsCache } from '../db/posts-cache';
import { communitiesCacheKey, communityPostsCacheKey, postsCacheKey } from './query-keys';
import { ApiError, fetchCommunities, fetchCommunityPosts, fetchPosts } from '../services/lemmy';
import { fetchMastodonTimeline } from '../services/mastodon';
import type { MastodonTimelineKind } from '../services/mastodon';
import { toLemmyPostView } from '../services/canonical/canonical-item';
import {
    fetchPiefedCommunities,
    fetchPiefedCommunityPosts,
    fetchPiefedCommunitySearch,
    fetchPiefedPosts,
} from '../services/piefed';

/**
 * Modern Lemmy (0.19.19+) and PieFed silently ignore the `nsfw`/`show_nsfw`
 * query params — NSFW filtering was moved to per-user account settings.
 * We handle it client-side by filtering the raw page. Variable page sizes
 * (e.g. 18/20 for Exclude) are fine; the virtualizer adapts to item count.
 */
export function clientFilterPosts(posts: LemmyPost[], nsfwFilter: NsfwFilter): LemmyPost[] {
    if (nsfwFilter === 'Only') return posts.filter((p) => p.nsfw);
    if (nsfwFilter === 'Exclude') return posts.filter((p) => !p.nsfw);
    return posts;
}

/** Extended PostPage that carries pagination state for both paging schemes. */
export interface FilteredPostPage extends PostPage {
    rawCount: number;
    /** Mastodon cursor for the next page; absent on numeric-page providers. */
    nextCursor?: string | null;
}

export interface PostsQueryParams {
    instance: string;
    feedType: PostFeedType;
    sort: PostSort;
    software: Software;
    nsfwFilter: NsfwFilter;
    auth: string;
}

/** Mastodon community surfaces arrive in a later slice; fail honestly until then. */
function assertFeedSoftware(software: Software, instance: string): void {
    if (software === 'mastodon') {
        throw new ApiError(`${instance} is a Mastodon instance; Mastodon communities are not supported yet`);
    }
}

function mastodonTimelineKind(feedType: PostFeedType, instance: string): MastodonTimelineKind {
    if (feedType === 'Local') return 'local';
    if (feedType === 'Subscribed') return 'home';
    if (feedType === 'All') return 'public';
    throw new ApiError(`${instance} Mastodon timelines do not offer the ${feedType} feed`);
}

async function fetchMastodonPostPage(params: PostsQueryParams, pageParam: number | string): Promise<FilteredPostPage> {
    const { instance, feedType, nsfwFilter, auth } = params;
    const kind = mastodonTimelineKind(feedType, instance);
    if (kind === 'home' && !auth) {
        throw new ApiError(
            `${instance} home timeline needs a Mastodon sign-in; sign-in arrives with the Mastodon login slice`,
        );
    }
    const cursor = typeof pageParam === 'string' && pageParam ? pageParam : undefined;
    const page = await fetchMastodonTimeline({
        instance,
        kind,
        limit: PAGE_SIZE,
        maxId: cursor ?? null,
        auth: auth ? auth : null,
    });
    const projected = page.items.map(toLemmyPostView);
    const filtered = clientFilterPosts(projected, nsfwFilter);
    // Mastodon pages are cursor-keyed and deliberately skip the IndexedDB
    // page cache (numeric Lemmy page keys cannot address them); TanStack
    // memory cache carries the session.
    const result: FilteredPostPage = {
        posts: filtered,
        page: 1,
        rawCount: projected.length,
        nextCursor: page.nextMaxId,
    };
    return result;
}

export async function fetchPostPage(params: PostsQueryParams, pageParam: number | string): Promise<FilteredPostPage> {
    const { instance, feedType, sort, software, nsfwFilter, auth } = params;
    if (software === 'mastodon') return fetchMastodonPostPage(params, pageParam);
    const numericPage = typeof pageParam === 'number' ? pageParam : 1;
    const page =
        software === 'piefed'
            ? await fetchPiefedPosts({
                  instance,
                  feedType,
                  sort,
                  page: numericPage,
                  limit: PAGE_SIZE,
                  nsfwFilter,
                  auth,
              })
            : await fetchPosts({ instance, feedType, sort, page: numericPage, limit: PAGE_SIZE, nsfwFilter, auth });
    const filtered = clientFilterPosts(page.posts, nsfwFilter);
    void putPostsCache(
        postsCacheKey(instance, feedType, sort, nsfwFilter, software, auth, numericPage),
        filtered,
    ).catch(() => {});
    return { posts: filtered, page: page.page, rawCount: page.posts.length };
}

interface CommunityPostsLoad {
    instance: string;
    communityId: number;
    sort: PostSort;
    software: Software;
    nsfwFilter: NsfwFilter;
    auth: string;
    pageParam: number;
}

async function loadCommunityPosts(args: CommunityPostsLoad): Promise<PostPage> {
    const { instance, communityId, sort, software, nsfwFilter, auth, pageParam } = args;
    return software === 'piefed'
        ? await fetchPiefedCommunityPosts({
              instance,
              communityId,
              sort,
              page: pageParam,
              limit: PAGE_SIZE,
              nsfwFilter,
              auth,
          })
        : await fetchCommunityPosts({
              instance,
              communityId,
              sort,
              page: pageParam,
              limit: PAGE_SIZE,
              nsfwFilter,
              auth,
          });
}

export async function fetchCommunityPostsPage(
    instance: string,
    communityId: number,
    sort: PostSort,
    software: Software,
    nsfwFilter: NsfwFilter,
    auth: string,
    pageParam: number,
): Promise<FilteredPostPage> {
    assertFeedSoftware(software, instance);
    const load = { instance, communityId, sort, software, nsfwFilter, auth, pageParam };
    const page = await loadCommunityPosts(load);
    const filtered = clientFilterPosts(page.posts, nsfwFilter);
    void putPostsCache(
        communityPostsCacheKey(instance, communityId, sort, nsfwFilter, software, auth, pageParam),
        filtered,
    ).catch(() => {});
    return { posts: filtered, page: page.page, rawCount: page.posts.length };
}

export function nextPostPage(lastPage: PostPage): number | undefined {
    const rawCount = (lastPage as FilteredPostPage).rawCount ?? PAGE_SIZE;
    return rawCount > 0 ? lastPage.page + 1 : undefined;
}

interface CommunitiesLoad {
    instance: string;
    type: FeedType;
    sort: CommunitySort;
    search: string;
    software: Software;
    nsfwFilter: NsfwFilter;
    auth: string;
    pageParam: number;
}

async function loadLemmyCommunities(args: CommunitiesLoad): Promise<CommunityPage> {
    const { instance, type, sort, search, software, nsfwFilter, auth, pageParam } = args;
    const page = await fetchCommunities({
        instance,
        type,
        sort,
        page: pageParam,
        limit: PAGE_SIZE,
        search: search || undefined,
        nsfwFilter,
        auth,
    });
    if (!search) {
        void putCommunitiesCache(
            communitiesCacheKey(instance, type, sort, nsfwFilter, software, auth, pageParam),
            page.communities,
        ).catch(() => {});
    }
    return page;
}

export async function fetchCommunitiesPage(
    instance: string,
    type: FeedType,
    sort: CommunitySort,
    search: string,
    software: Software,
    nsfwFilter: NsfwFilter,
    auth: string,
    pageParam: number,
): Promise<CommunityPage> {
    assertFeedSoftware(software, instance);
    const load = { instance, type, sort, search, software, nsfwFilter, auth, pageParam };
    if (software === 'piefed') {
        return fetchPiefedCommunitiesPage(load);
    }
    return loadLemmyCommunities(load);
}

async function searchPiefedCommunities(args: CommunitiesLoad): Promise<CommunityPage> {
    const { instance, search, nsfwFilter, type, auth, pageParam } = args;
    const communities =
        pageParam === 1
            ? await fetchPiefedCommunitySearch(instance, search, PAGE_SIZE, fetch, nsfwFilter, type, auth)
            : [];
    return { communities, page: pageParam };
}

async function listPiefedCommunities(args: CommunitiesLoad): Promise<CommunityPage> {
    const { instance, type, sort, nsfwFilter, auth, pageParam } = args;
    const page = await fetchPiefedCommunities({
        instance,
        type,
        sort,
        page: pageParam,
        limit: PAGE_SIZE,
        nsfwFilter,
        auth,
    });
    void putCommunitiesCache(
        communitiesCacheKey(instance, type, sort, nsfwFilter, 'piefed', auth, pageParam),
        page.communities,
    ).catch(() => {});
    return page;
}

async function fetchPiefedCommunitiesPage(args: CommunitiesLoad): Promise<CommunityPage> {
    if (args.search) {
        return searchPiefedCommunities(args);
    }
    return listPiefedCommunities(args);
}
