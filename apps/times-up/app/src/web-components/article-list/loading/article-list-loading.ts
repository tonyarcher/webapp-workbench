import { fetchLibrary, libraryKey, markLibraryStructureChanged, queryClient } from '../../../packages/data/query';
import { remapIndexById } from '../../../packages/util/list-order';
import { dedupArticles } from '../../../services/feeds/article-dedup';
import { capItems } from '../../../services/pagination';
import { rankArticlesByHot } from '../../../services/filters/keyword-ranking';
import { partitionPriorityArticles } from '../../../services/reading/priority-inbox';
import { activeSnoozedIds, loadSnoozed } from '../../../services/reading/snooze';
import { cachedArticleExcerpt, loadArticleExcerpt } from '../../../services/filters/excerpts';
import { clearSelectionAction } from '../interaction/article-list-selection';
import { applyResumeAction, insertArticleForReveal } from '../interaction/article-list-targets';
import { interestingActiveFor, loadInterestingBatchAction } from '../interesting/article-list-interesting';
import { folderFeedsOf } from '../view/article-list-view-scope';
import { beginReset, type LoadStep, loadSettled, pageRequested } from './article-list-load-state';
import type { LoadingHost } from './article-list-loading-host';
import { loadLocalFallback } from './article-list-offline';
import { loadFolderPageAction, loadSearchPageAction, loadSinglePageAction } from './article-list-paging';

export type { LoadingHost };

/** Replace the list for the current view. The load machine decides whether
 * this starts now, queues behind the load in flight, or waits for the
 * library; `clear` is set on every path that replaces the list. */
export async function resetList(host: LoadingHost): Promise<void> {
    await applyStep(host, beginReset(host.loadState));
}

/** Infinite-scroll paging: append the next page, but only from idle. */
export async function loadNextPageAction(host: LoadingHost): Promise<void> {
    await applyStep(host, pageRequested(host.loadState));
}

/** Applies one load-machine transition; paging appends, resets replace. */
export async function applyStep(host: LoadingHost, step: LoadStep): Promise<void> {
    if (step.clear) clearList(host);
    host.loadState = step.state;
    if (step.start !== null) await runLoad(host, step.start);
}

export function clearList(host: LoadingHost): void {
    host.items = [];
    host.loadError = null;
    host.mutedHidden = 0;
    host.priorityHidden = 0;
    host.lastAutoMark = 0;
    clearSelectionAction(host);
    host.cursors.clear();
    host.feedHasMore.clear();
    host.hasMoreSingle = true;
    host.cursor = -1;
    host.resumeApplied = false;
    host.feedWindowOffset = 0;
    host.lastFeedSetKey = feedSetKey(host);
    const el = host.scrollElRef.value;
    if (el) el.scrollTop = 0;
}

/**
 * Fetch the page for `gen`. Pages accumulate (infinite scroll); the paging
 * actions drop a result whose generation no longer matches, so a superseded
 * load cannot be written into the list that replaced it. A failure sets a
 * banner instead of an empty list: without it the view reads as "no
 * articles" while the sidebar badge still counts them.
 */
export async function runLoad(host: LoadingHost, gen: number): Promise<void> {
    try {
        await loadPageSource(host, gen);
        await prefetchPageExcerpts(host);
        applyLoadedItems(host);
    } catch (err) {
        console.error('article page load failed', err);
        if (gen === host.loadState.gen) {
            const loaded = await loadLocalFallback(host).catch(() => false);
            if (loaded) applyLoadedItems(host);
            else host.loadError = 'Could not load articles. Check your connection and try again.';
        }
    } finally {
        const step = loadSettled(host.loadState);
        host.loadState = step.state;
        if (step.start !== null) void runLoad(host, step.start);
    }
}

/** Load card text for the whole page before the first paint. Cards never
 * patch excerpt text on scroll: the list is rendered once, then left alone
 * until an explicit action changes it. */
async function prefetchPageExcerpts(host: LoadingHost): Promise<void> {
    const missing: string[] = [];
    const seen = new Set<string>();
    const updates: Record<string, string | null> = {};
    for (const article of host.items) {
        if (seen.has(article.id)) continue;
        seen.add(article.id);
        const cached = cachedArticleExcerpt(article.id);
        if (cached === undefined) missing.push(article.id);
        else updates[article.id] = cached;
    }
    if (missing.length) {
        const texts = await Promise.all(missing.map((id) => loadArticleExcerpt(id)));
        missing.forEach((id, i) => {
            updates[id] = texts[i] ?? null;
        });
    }
    if (Object.keys(updates).length) host.rowExcerpts = { ...host.rowExcerpts, ...updates };
}

function applyLoadedItems(host: LoadingHost): void {
    const snoozed = activeSnoozedIds(loadSnoozed());
    host.items = host.items.filter((article) => !snoozed.has(article.id));
    applyPriorityFilter(host);
    if (host.deepLinkArticle) host.items = insertArticleForReveal(host.items, host.deepLinkArticle, host.sort);
    host.items = dedupArticles(host.items);
    rerankHot(host);
    applyResumeAction(host as never);
}

/**
 * Keyword volume/spin is ranking evidence, not a filter: it only reorders the
 * hot list, and the base hot score stays the fallback when nothing matches.
 * Reordering moves rows under index-based state, so remap the cursor, the
 * selection anchor, and the auto-mark boundary by article id.
 */
function rerankHot(host: LoadingHost): void {
    if (host.sort !== 'hot') return;
    const previous = host.items;
    const next = rankArticlesByHot(previous);
    host.cursor = remapIndexById(previous, next, host.cursor);
    host.selectAnchor = remapIndexById(previous, next, host.selectAnchor);
    host.lastAutoMark = remapIndexById(previous, next, host.lastAutoMark);
    host.items = next;
}

function applyPriorityFilter(host: LoadingHost): void {
    if (!host.priorityOnly) {
        host.priorityHidden = 0;
        return;
    }
    const { keep, hidden } = partitionPriorityArticles(host.items);
    // Priority scans up to the API's 500-row cap to find must-read stories,
    // but the page size setting still decides how many cards the view shows.
    const capped = capItems(keep, host.pageSize);
    host.items = capped;
    host.priorityHidden += hidden.length + (keep.length - capped.length);
}

async function loadPageSource(host: LoadingHost, gen: number): Promise<void> {
    if (interestingActiveFor(host.view)) {
        return loadInterestingBatchAction(host as never, gen);
    }
    if (host.view.kind === 'search') {
        return loadSearchPageAction(host as never, gen);
    }
    if (host.view.kind === 'folder' || host.view.kind === 'interesting') {
        return loadFolderPageAction(host as never, gen);
    }
    return loadSinglePageAction(host as never, gen);
}

/**
 * The loader depends on library feed membership in two views: a folder
 * (its feeds) and All/Hot (every feed). `fetchLibrary()` paints feeds
 * after folders, so the first load can run against an empty set. Reload
 * when the set changes, or the view stays empty until something else
 * resets it.
 */
export function feedSetKey(host: LoadingHost): string {
    if (host.view.kind === 'folder' || host.view.kind === 'interesting') {
        return folderFeedsOf(host.view, host.library.data)
            .map((f) => f.id)
            .join(',');
    }
    if (host.view.kind === 'all' && host.sort === 'hot') {
        return (host.library.data?.feeds ?? []).map((f) => f.id).join(',');
    }
    return '';
}

export function needsLibrary(host: LoadingHost): boolean {
    return (
        host.view.kind === 'folder' ||
        host.view.kind === 'interesting' ||
        (host.view.kind === 'all' && host.sort === 'hot')
    );
}

export function refreshFeedSetKey(host: LoadingHost): void {
    if (
        host.view.kind !== 'folder' &&
        host.view.kind !== 'interesting' &&
        !(host.view.kind === 'all' && host.sort === 'hot')
    )
        return;
    const key = feedSetKey(host);
    if (key === host.lastFeedSetKey) return;
    host.lastFeedSetKey = key;
    void resetList(host);
}

export function canLoadMore(host: LoadingHost): boolean {
    if (host.view.kind === 'search') return false;
    if (host.items.length >= host.pageSize) return false;
    if (
        host.view.kind === 'feed' ||
        host.view.kind === 'folder' ||
        host.view.kind === 'interesting' ||
        (host.view.kind === 'all' && host.sort !== 'hot')
    ) {
        return host.hasMoreSingle;
    }
    const feeds = host.library.data?.feeds ?? [];
    if (!feeds.length) return false;
    return feeds.some((f) => host.feedHasMore.get(f.id) !== false);
}

export function retryLibrary(): void {
    markLibraryStructureChanged();
    void queryClient.invalidateQueries({ queryKey: libraryKey });
}

export async function refetchLibrary(): Promise<void> {
    await fetchLibrary();
}
