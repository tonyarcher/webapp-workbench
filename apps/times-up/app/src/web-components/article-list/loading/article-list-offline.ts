import { getAllArticles } from '../../../db/db-query';
import { getFeeds, getFolders } from '../../../db/db';
import { filterMutedArticles, loadMuteRules } from '../../../services/filters/mute-rules';
import { searchLocalLibrary } from '../../../services/storage/offline-search';
import { folderFeedsOf } from '../view/article-list-view-scope';
import { searchQuery } from '../interaction/article-list-search';
import type { LoadingHost } from './article-list-loading';
import type { Article, Feed, Folder } from '../../../packages/core/types';

/** Library offset per host, so paging slices stay aligned after mute filters. */
const fallbackOffsets = new WeakMap<object, number>();

function sortLibrary(articles: Article[], sort: LoadingHost['sort']): Article[] {
    const sorted = [...articles];
    if (sort === 'hot') sorted.sort((a, b) => b.hot - a.hot || b.published - a.published);
    else if (sort === 'oldest') sorted.sort((a, b) => a.published - b.published);
    else sorted.sort((a, b) => b.published - a.published);
    return sorted;
}

async function libraryFeeds(host: LoadingHost): Promise<{ feeds: Feed[]; folders: Folder[] }> {
    const cached = host.library.data;
    if (cached) return cached;
    const [feeds, folders] = await Promise.all([
        getFeeds().catch(() => [] as Feed[]),
        getFolders().catch(() => [] as Folder[]),
    ]);
    return { feeds, folders };
}

/**
 * Offline fallback for the article list (H1): when the server page load
 * fails, serve the next slice of the local IndexedDB library for the
 * current view instead of an empty error state. Returns false when the
 * view has no local equivalent (interesting ranking, saved snapshots).
 */
export async function loadLocalFallback(host: LoadingHost): Promise<boolean> {
    const view = host.view;
    if (
        view.kind === 'interesting' ||
        view.kind === 'saved' ||
        view.kind === 'shared' ||
        view.kind === 'shared-board'
    ) {
        return false;
    }
    let library: Article[];
    if (view.kind === 'search') {
        library = await searchLocalLibrary(searchQuery(host as never));
    } else if (view.kind === 'all' || view.kind === 'feed' || view.kind === 'folder') {
        const all = await getAllArticles();
        library = all.filter((article) => {
            if (view.kind === 'feed') return article.feedId === view.id;
            return true;
        });
        if (view.kind === 'folder') {
            const feedLibrary = await libraryFeeds(host);
            const feedIds = new Set(folderFeedsOf(view, feedLibrary).map((f) => f.id));
            library = library.filter((article) => feedIds.has(article.feedId));
        }
        library = sortLibrary(library, host.sort);
    } else {
        return false;
    }
    if (host.unreadOnly || host.hideRead) library = library.filter((article) => article.read === 0);
    const offset = host.items.length === 0 ? 0 : (fallbackOffsets.get(host) ?? host.items.length);
    const slice = library.slice(offset, offset + host.pageSize);
    if (!slice.length) return false;
    fallbackOffsets.set(host, offset + slice.length);
    host.hasMoreSingle = offset + slice.length < library.length;
    const feedLibrary = await libraryFeeds(host);
    const lookup: Record<string, readonly string[]> = {};
    for (const feed of feedLibrary.feeds) lookup[feed.id] = feed.folderIds;
    const visible = filterMutedArticles(slice, loadMuteRules(), lookup);
    host.mutedHidden += slice.length - visible.length;
    const existing = new Set(host.items.map((a) => a.id));
    host.items = [...host.items, ...visible.filter((a) => !existing.has(a.id))];
    return true;
}
