import type { Feed, FeedSort } from '../../../packages/core/types';

/** Unread rows a folder can contribute to All, skipping ignored folders. */
export function interestingBadgeCap(
    feeds: readonly Feed[],
    folderId: string,
    ignored: Record<string, boolean>,
): number {
    return feeds
        .filter((f) => f.folderIds.includes(folderId) && !f.folderIds.some((fid) => ignored[fid]))
        .reduce((sum, f) => sum + f.unread, 0);
}

export function sortedFeeds(feeds: Feed[], feedSort: FeedSort): Feed[] {
    if (feedSort !== 'unread') return feeds;
    return [...feeds].sort(
        (a, b) =>
            Number(b.unread > 0) - Number(a.unread > 0) ||
            a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }),
    );
}

export function visibleFeeds(feeds: Feed[], hideReadByFolder: Record<string, boolean>, folderKey: string): Feed[] {
    return hideReadByFolder[folderKey] ? feeds.filter((f) => f.unread > 0) : feeds;
}

export function folderFeedsFor(
    allFeeds: Feed[],
    folderId: string,
    feedSort: FeedSort,
    hideReadByFolder: Record<string, boolean>,
): Feed[] {
    const feeds = allFeeds.filter((f) => f.folderIds.includes(folderId));
    const visible = visibleFeeds(feeds, hideReadByFolder, folderId);
    return sortedFeeds(visible, feedSort);
}

export function uncategorizedFor(allFeeds: Feed[], feedSort: FeedSort): Feed[] {
    return sortedFeeds(
        allFeeds.filter((f) => f.folderIds.length === 0),
        feedSort,
    );
}

export function folderUnreadFor(allFeeds: Feed[], folderId: string): number {
    return allFeeds.filter((f) => f.folderIds.includes(folderId)).reduce((sum, f) => sum + f.unread, 0);
}

/** Move one id before or after a target id in an order list; a null target appends. */
export function moveIdInOrder(
    current: string[],
    draggedId: string,
    targetId: string | null,
    position: 'before' | 'after' | null = 'before',
): string[] {
    if (targetId === draggedId) return [...current];
    const ids = [...current];
    const from = ids.indexOf(draggedId);
    if (from < 0) return ids;
    ids.splice(from, 1);
    if (targetId) {
        const to = ids.indexOf(targetId);
        ids.splice(to < 0 ? ids.length : to + (position === 'after' ? 1 : 0), 0, draggedId);
    } else {
        ids.push(draggedId);
    }
    return ids;
}
