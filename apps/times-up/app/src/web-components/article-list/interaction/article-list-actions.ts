// (no query imports needed)
import { markAllRead, markReadBefore, markShownRead, toggleStar } from '../../../packages/data/mutations';
import type { Article, Feed, View } from '../../../packages/core/types';

interface OpenHost {
    items: Article[];
    cursor: number;
    dispatchEvent(e: Event): boolean;
    library: { data?: { feeds: Feed[]; folders: unknown } };
}

export async function openArticleAction(host: OpenHost, article: Article) {
    const index = host.items.findIndex((a) => a.id === article.id);
    host.cursor = index;
    host.dispatchEvent(
        new CustomEvent('open-article', {
            detail: { article, index, items: host.items },
            bubbles: true,
            composed: true,
        }),
    );
}

function findArticle(items: Article[], id: string): Article | undefined {
    for (const a of items) {
        if (a.id === id) return a;
        const dup = a.duplicates?.find((d) => d.id === id);
        if (dup) return dup;
    }
    return undefined;
}

function withGroupFlags(a: Article): Article {
    return a;
}

function mapArticleById(items: Article[], id: string, patch: Partial<Article>): Article[] {
    return items.map((a) => {
        if (a.id === id) return withGroupFlags({ ...a, ...patch });
        const dups = a.duplicates;
        if (!dups) return a;
        const idx = dups.findIndex((d) => d.id === id);
        if (idx === -1) return a;
        const nextDups = dups.slice();
        nextDups[idx] = { ...nextDups[idx]!, ...patch };
        return withGroupFlags({ ...a, duplicates: nextDups });
    });
}

export async function toggleStarAction(host: { items: Article[]; pendingStarIds?: Set<string> }, article: Article) {
    host.pendingStarIds ??= new Set<string>();
    const row =
        host.items.find((a) => a.id === article.id || a.duplicates?.some((d) => d.id === article.id)) ?? article;
    const members = [row, ...(row.duplicates ?? [])];
    const anyStarred = members.some((m) => m.starred);
    const targets = anyStarred ? members.filter((m) => m.starred) : [findArticle(host.items, article.id) ?? article];
    const nextStarred = !anyStarred;
    const pending = targets.filter((m) => !host.pendingStarIds!.has(m.id));
    if (pending.length === 0) return;
    for (const m of pending) host.pendingStarIds!.add(m.id);
    const prev = new Map(pending.map((m) => [m.id, m.starred]));
    for (const m of pending) host.items = mapArticleById(host.items, m.id, { starred: nextStarred });
    try {
        const results = await Promise.all(pending.map((m) => toggleStar(m.id, nextStarred)));
        results.forEach((ok, i) => {
            if (!ok) {
                const m = pending[i]!;
                host.items = mapArticleById(host.items, m.id, { starred: prev.get(m.id) ?? !nextStarred });
            }
        });
    } finally {
        for (const m of pending) host.pendingStarIds!.delete(m.id);
    }
}

export async function markShownReadAction(host: { items: Article[]; hideRead: boolean; reset(): Promise<void> }) {
    const ids: string[] = [];
    for (const a of host.items) {
        if (a.read === 0) ids.push(a.id);
        for (const dup of a.duplicates ?? []) if (dup.read === 0) ids.push(dup.id);
    }
    if (!ids.length) return;
    const ok = await markShownRead(ids);
    if (!ok) {
        // Reset so the list recovers instead of staying stuck with
        // optimistically-painted read rows and no refresh.
        await host.reset();
        return;
    }
    host.hideRead = true;
    await host.reset();
}

export async function markBeforeAction(
    host: { view: View; hideRead: boolean; reset(): Promise<void>; folderFeeds(): Feed[] },
    cutoff: number | null,
) {
    if (cutoff === null) {
        if (host.view.kind === 'feed') await markAllRead(host.view.id);
        else if (host.view.kind === 'folder' || host.view.kind === 'interesting')
            for (const feed of host.folderFeeds()) await markAllRead(feed.id);
        else await markAllRead();
    } else {
        const feedIds =
            host.view.kind === 'feed'
                ? [host.view.id]
                : host.view.kind === 'folder' || host.view.kind === 'interesting'
                  ? host.folderFeeds().map((f) => f.id)
                  : undefined;
        await markReadBefore(feedIds, cutoff);
    }
    host.hideRead = true;
    await host.reset();
}

/** Refresh jobs (the per-view "elevator button") live in article-list-refresh.ts. */

export { handleCursorKey, handleListKey, type CursorHost, type ListKeyHost } from './article-list-shortcuts';
