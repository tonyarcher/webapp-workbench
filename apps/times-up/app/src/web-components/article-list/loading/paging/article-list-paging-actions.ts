import { type FeedFolderLookup } from '../../../../services/filters/mute-rules';
import { searchQuery } from '../../interaction/article-list-search';
import type { Article, ArticleSort, Feed, View } from '../../../../packages/core/types';
import { articlesApi } from '../../../../services/api';
import { lookupFromFeeds, fetchSinglePage, fetchFolderPage } from './article-list-paging-single';
import { fetchFeedSetWindow, getActiveFeeds, nextWindow } from './article-list-paging-window';

/** Paging state the load actions read and update on the component (`this as never`). */
export interface PageHost {
    view: View;
    sort: ArticleSort;
    unreadOnly: boolean;
    hideRead: boolean;
    pageSize: number;
    items: Article[];
    gen: number;
    searchScope: string;
    hasMoreSingle: boolean;
    cursors: Map<string, string | undefined>;
    feedHasMore: Map<string, boolean>;
    feedWindowOffset: number;
    mutedHidden: number;
    priorityOnly: boolean;
    library: { data?: { feeds: Feed[] } };
}

export async function loadSearchPageAction(host: PageHost, gen: number): Promise<void> {
    if (host.view.kind !== 'search') return;
    const q = searchQuery({
        view: host.view,
        searchScope: host.searchScope,
        cursors: host.cursors,
        dispatchEvent: () => false,
        requestUpdate: () => undefined,
    });
    if (!q) {
        if (gen !== host.gen) return;
        host.items = [];
        host.hasMoreSingle = false;
        host.cursors.clear();
        return;
    }
    const scope =
        host.view.scope === 'folder' && host.view.id
            ? `folder:${host.view.id}`
            : host.view.scope === 'feed' && host.view.id
              ? `feed:${host.view.id}`
              : 'all';
    const res = await articlesApi.page({
        scope,
        q,
        sort: host.sort,
        limit: host.pageSize,
        cursor: host.cursors.get('search'),
    });
    if (gen !== host.gen) return;
    host.items = res.items;
    host.hasMoreSingle = false;
    host.mutedHidden = 0;
}

export async function loadSinglePageAction(host: PageHost, gen: number): Promise<void> {
    const feedId = host.view.kind === 'feed' ? host.view.id : undefined;
    const lookup = lookupFromFeeds(host.library.data?.feeds);
    if (host.view.kind === 'all' && host.sort === 'hot') {
        await loadFeedSetPageAction(host, host.library.data?.feeds ?? [], gen);
        return;
    }
    const res = await fetchSinglePage(
        feedId,
        host.cursors,
        host.unreadOnly,
        host.hideRead,
        host.sort,
        host.pageSize,
        host.items,
        lookup,
        host.priorityOnly,
    );
    if (gen !== host.gen) return;
    host.hasMoreSingle = res.hasMore;
    host.items = res.items;
    host.mutedHidden = res.mutedHidden;
    if (res.nextCursor) host.cursors.set(feedId ?? 'all', res.nextCursor);
}

export async function loadFolderPageAction(host: PageHost, gen: number): Promise<void> {
    if (host.view.kind !== 'folder' && host.view.kind !== 'interesting') return;
    const key = `folder:${host.view.id}`;
    const lookup = lookupFromFeeds(host.library.data?.feeds);
    const res = await fetchFolderPage(
        key,
        host.cursors,
        host.unreadOnly,
        host.hideRead,
        host.sort,
        host.pageSize,
        host.items,
        lookup,
        host.priorityOnly,
    );
    if (gen !== host.gen) return;
    host.hasMoreSingle = res.hasMore;
    host.items = res.items;
    host.mutedHidden = res.mutedHidden;
    if (res.nextCursor) host.cursors.set(key, res.nextCursor);
}

function applyHasMoreEntries(host: PageHost, entries: Array<[string, boolean]>): void {
    for (const [id, hasMore] of entries) host.feedHasMore.set(id, hasMore);
}

function fetchWindowForHost(host: PageHost, windowFeeds: Feed[], gen: number, lookup: FeedFolderLookup) {
    return fetchFeedSetWindow(
        windowFeeds,
        host.cursors,
        host.feedHasMore,
        host.unreadOnly,
        host.hideRead,
        host.sort,
        host.pageSize,
        host.items,
        gen,
        () => host.gen,
        lookup,
    );
}

async function stepFeedSetPage(
    host: PageHost,
    feeds: Feed[],
    gen: number,
    lookup: FeedFolderLookup,
    mutedHidden: number,
): Promise<{ done: boolean; mutedHidden: number }> {
    const active = getActiveFeeds(feeds, host.feedHasMore);
    if (!active.length) return { done: true, mutedHidden };
    const windowFeeds = nextWindow(active, host.feedWindowOffset, host.pageSize);
    host.feedWindowOffset += windowFeeds.length;
    const result = await fetchWindowForHost(host, windowFeeds, gen, lookup);
    if (!result || gen !== host.gen) return { done: true, mutedHidden };
    applyHasMoreEntries(host, result.hasMoreEntries);
    const nextHidden = mutedHidden + result.mutedHidden;
    if (result.kept.length) {
        host.items = result.items;
        host.mutedHidden = nextHidden;
        return { done: true, mutedHidden: nextHidden };
    }
    return { done: false, mutedHidden: nextHidden };
}

export async function loadFeedSetPageAction(host: PageHost, feeds: Feed[], gen: number): Promise<void> {
    const lookup = lookupFromFeeds(feeds);
    let mutedHidden = 0;
    while (true) {
        const step = await stepFeedSetPage(host, feeds, gen, lookup, mutedHidden);
        mutedHidden = step.mutedHidden;
        if (step.done) {
            if (gen === host.gen) host.mutedHidden = mutedHidden;
            return;
        }
    }
}
