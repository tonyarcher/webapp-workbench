import { moveFeed, reorderFolders, reorderSavedSearches } from '../../../packages/data/mutations';
import type { Feed } from '../../../packages/core/types';

interface DragHost {
    /** Element lifetime: a route change mid-drag must not leave the scroll loop running. */
    isConnected?: boolean;
    dragging: { kind: 'folder' | 'feed' | 'savedSearch' | 'interesting' | 'view'; id: string } | null;
    dragPosition: 'before' | 'after' | null;
    dragTargetEl: HTMLElement | null;
    collapsed: Record<string, boolean>;
    shadowRoot: ShadowRoot | null;
    libraryData: { feeds: Feed[]; folders: { id: string }[]; savedSearches?: { id: string }[] };
    interestingOrder?: string[];
    toggleFolder(id: string): void;
    clearDragOver(): void;
}

export type DragKind = NonNullable<DragHost['dragging']>['kind'];

const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_MAX_STEP_PX = 18;
const AUTO_SCROLL_MIN_STEP_PX = 3;

/**
 * Pixels to scroll this frame from how deep the pointer is in an edge zone.
 * Negative scrolls up, positive down, zero in the middle. Speed ramps with
 * depth so a small pull near the edge moves slowly and a pull past it moves
 * fast, which is what makes a long drag controllable.
 */
export function autoScrollStep(pointerY: number, top: number, bottom: number): number {
    if (pointerY < top + AUTO_SCROLL_EDGE_PX) return -stepFor(top + AUTO_SCROLL_EDGE_PX - pointerY);
    if (pointerY > bottom - AUTO_SCROLL_EDGE_PX) return stepFor(pointerY - (bottom - AUTO_SCROLL_EDGE_PX));
    return 0;
}

function stepFor(depth: number): number {
    const ratio = Math.min(Math.max(depth, 0), AUTO_SCROLL_EDGE_PX) / AUTO_SCROLL_EDGE_PX;
    return Math.round(AUTO_SCROLL_MIN_STEP_PX + ratio * (AUTO_SCROLL_MAX_STEP_PX - AUTO_SCROLL_MIN_STEP_PX));
}

interface AutoScrollState {
    frame: number | null;
    x: number;
    y: number;
}

const autoScroll: AutoScrollState = { frame: null, x: 0, y: 0 };

function navOf(host: DragHost): HTMLElement | null {
    return (host.shadowRoot?.querySelector('.nav') as HTMLElement | null) ?? null;
}

/** The nearest ancestor that actually scrolls; the nav itself may not. */
function scrollContainerOf(host: DragHost): HTMLElement | null {
    for (let node = navOf(host); node; node = node.parentElement) {
        if (node.scrollHeight > node.clientHeight + 1) return node;
    }
    return navOf(host);
}

function startAutoScroll(host: DragHost): void {
    if (autoScroll.frame !== null || typeof requestAnimationFrame === 'undefined') return;
    const tick = (): void => {
        const container = host.dragging && host.isConnected !== false ? scrollContainerOf(host) : null;
        if (!container) {
            stopAutoScroll();
            return;
        }
        const rect = container.getBoundingClientRect();
        const step = autoScrollStep(autoScroll.y, rect.top, rect.bottom);
        const before = container.scrollTop;
        container.scrollTop += step;
        if (container.scrollTop !== before) retarget(host);
        autoScroll.frame = requestAnimationFrame(tick);
    };
    autoScroll.frame = requestAnimationFrame(tick);
}

export function stopAutoScroll(): void {
    if (autoScroll.frame === null) return;
    if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(autoScroll.frame);
    autoScroll.frame = null;
}

function retarget(host: DragHost): void {
    const under = (host.shadowRoot?.elementFromPoint(autoScroll.x, autoScroll.y) as HTMLElement | null) ?? null;
    applyTarget(host, under, autoScroll.y);
}

export function lineSide(row: HTMLElement, clientY: number): 'before' | 'after' | null {
    const rect = row.getBoundingClientRect();
    if (rect.height <= 0) return null;
    return clientY < rect.top + rect.height / 2 ? 'before' : 'after';
}

export function handleDragStart(host: DragHost, e: DragEvent, kind: DragKind, id: string) {
    host.dragging = { kind, id };
    if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', JSON.stringify({ kind, id }));
    }
    (e.target as HTMLElement).closest('.item, .feed-row')?.classList.add('dragging');
    if (kind === 'feed') host.shadowRoot?.querySelector('[data-no-folder]')?.classList.add('visible');
}

function clearLine(target: HTMLElement | null): void {
    target?.classList.remove('drop-before', 'drop-after');
}

function selectorFor(kind: DragKind): string {
    if (kind === 'feed') return '[data-folder-id], [data-feed-id], [data-no-folder], [data-interesting-id]';
    if (kind === 'folder') return '[data-folder-id], [data-interesting-id]';
    if (kind === 'savedSearch') return '[data-saved-search-id]';
    if (kind === 'view') return '[data-view-id]';
    return '[data-interesting-id]';
}

/**
 * Row of the dragged kind nearest the pointer by midpoint distance. Crossing
 * rows of other kinds (folders while dragging a view) keeps the nearest
 * own-kind row instead of snapping to the nav midpoint edge.
 */
function nearestRow(nav: HTMLElement, selector: string, clientY: number): HTMLElement | null {
    const rows = [...nav.querySelectorAll<HTMLElement>(selector)];
    if (rows.length === 0) return null;
    let best = rows[0]!;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const row of rows) {
        const rect = row.getBoundingClientRect();
        const distance = Math.abs(clientY - (rect.top + rect.height / 2));
        if (distance < bestDistance) {
            bestDistance = distance;
            best = row;
        }
    }
    return best;
}

function applyTarget(host: DragHost, raw: HTMLElement | null, clientY: number): void {
    const kind = host.dragging?.kind;
    if (!kind) return;
    const nav = navOf(host);
    const selector = selectorFor(kind);
    // Interesting rows are a dead zone for view/saved-search drags: clear the
    // indicator there instead of snapping it to the first/last row of the kind.
    const overInteresting = raw?.closest<HTMLElement>('[data-interesting-id]') ?? null;
    if (overInteresting && (kind === 'view' || kind === 'savedSearch')) {
        if (host.dragTargetEl !== overInteresting) {
            host.dragTargetEl?.classList.remove('drag-over');
            clearLine(host.dragTargetEl);
            host.dragTargetEl = overInteresting;
            host.dragPosition = null;
        }
        return;
    }
    let target = raw?.closest<HTMLElement>(selector) ?? nav;
    if (target === nav && nav) target = nearestRow(nav, selector, clientY) ?? nav;
    const ordered = kind === 'view' || kind === 'interesting' || kind === 'savedSearch';
    const side = ordered && target?.hasAttribute('data-view-id') === true ? lineSide(target, clientY) : null;
    const interestingSide =
        ordered && target?.hasAttribute('data-interesting-id') === true ? lineSide(target, clientY) : null;
    const savedSide =
        ordered && target?.hasAttribute('data-saved-search-id') === true ? lineSide(target, clientY) : null;
    const folderSide =
        kind === 'folder' &&
        target &&
        target !== nav &&
        (target.hasAttribute('data-folder-id') || target.hasAttribute('data-interesting-id'))
            ? lineSide(target, clientY)
            : null;
    const position = side ?? interestingSide ?? savedSide ?? folderSide;
    if (host.dragTargetEl !== target) {
        host.dragTargetEl?.classList.remove('drag-over');
        clearLine(host.dragTargetEl);
        host.dragTargetEl = target;
        host.dragPosition = position;
        if (position && target && target !== nav) {
            target.classList.add(position === 'before' ? 'drop-before' : 'drop-after');
        } else {
            host.dragTargetEl?.classList.add('drag-over');
        }
    } else if ((ordered || kind === 'folder') && target && target !== nav) {
        if (host.dragPosition !== position) {
            clearLine(target);
            host.dragPosition = position;
            if (position) target.classList.add(position === 'before' ? 'drop-before' : 'drop-after');
        }
    }
}

export function handleDragOver(host: DragHost & { shadowRoot: ShadowRoot | null }, e: DragEvent) {
    if (!host.dragging) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    autoScroll.x = e.clientX;
    autoScroll.y = e.clientY;
    startAutoScroll(host);
    applyTarget(host, e.target as HTMLElement, e.clientY);
}

export function handleDragLeave(
    host: DragHost & { shadowRoot: ShadowRoot | null; dragTargetEl: HTMLElement | null },
    e: DragEvent,
) {
    const nav = host.shadowRoot?.querySelector('.nav');
    const related = e.relatedTarget as Node | null;
    if (!nav || !nav.contains(related)) {
        host.dragTargetEl?.classList.remove('drag-over');
        clearLine(host.dragTargetEl);
        host.dragTargetEl = null;
        host.dragPosition = null;
        stopAutoScroll();
    }
}

export function handleClearDragOver(host: DragHost) {
    stopAutoScroll();
    host.dragTargetEl?.classList.remove('drag-over');
    clearLine(host.dragTargetEl);
    host.dragTargetEl = null;
    host.dragPosition = null;
}

export function handleEndDrag(host: DragHost) {
    host.dragging = null;
    host.dragPosition = null;
    host.shadowRoot?.querySelector('.dragging')?.classList.remove('dragging');
    host.shadowRoot?.querySelector('[data-no-folder]')?.classList.remove('visible');
    host.shadowRoot?.querySelector('.drop-before')?.classList.remove('drop-before');
    host.shadowRoot?.querySelector('.drop-after')?.classList.remove('drop-after');
    handleClearDragOver(host);
}

/** Folder order after dropping `draggedId` on `targetId` (before/after its row). */
export function reorderFolderIds(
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
        if (to < 0) ids.push(draggedId);
        else ids.splice(to + (position === 'after' ? 1 : 0), 0, draggedId);
    } else {
        ids.push(draggedId);
    }
    return ids;
}

export async function handleFolderReorder(
    host: DragHost & { libraryData: { folders: { id: string }[] } },
    folderId: string,
    target: { folderId: string | null },
    position: 'before' | 'after' | null = 'before',
) {
    const ids = reorderFolderIds(
        host.libraryData.folders.map((f) => f.id),
        folderId,
        target.folderId,
        position,
    );
    await reorderFolders(ids);
}

export async function handleSavedSearchReorder(
    host: DragHost & { libraryData: { savedSearches?: { id: string }[] } },
    searchId: string,
    targetId: string | null,
    position: 'before' | 'after' | null = 'before',
) {
    const ids = (host.libraryData.savedSearches ?? []).map((s) => s.id);
    const from = ids.indexOf(searchId);
    if (from < 0) return;
    ids.splice(from, 1);
    if (targetId && targetId !== searchId) {
        const to = ids.indexOf(targetId);
        if (to < 0) ids.push(searchId);
        else ids.splice(to + (position === 'after' ? 1 : 0), 0, searchId);
    } else {
        ids.push(searchId);
    }
    await reorderSavedSearches(ids);
}

export function reorderInterestingIds(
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
        if (to < 0) ids.push(draggedId);
        else ids.splice(to + (position === 'after' ? 1 : 0), 0, draggedId);
    } else {
        ids.push(draggedId);
    }
    return ids;
}

export async function handleFeedMove(
    host: DragHost & {
        libraryData: { feeds: Feed[] };
        collapsed: Record<string, boolean>;
        toggleFolder(id: string): void;
    },
    feedId: string,
    target: { folderId: string | null },
) {
    const feed = host.libraryData.feeds.find((f) => f.id === feedId);
    if (!feed) return;
    const next = target.folderId ? [target.folderId] : [];
    const same = feed.folderIds.length === next.length && feed.folderIds.every((id, i) => id === next[i]);
    if (same) return;
    await moveFeed(feedId, target.folderId);
    if (target.folderId && host.collapsed[target.folderId] !== false) host.toggleFolder(target.folderId);
}

/** What a drop lands on, resolved once so the indicator and the drop agree. */
export interface ResolvedDropTarget {
    folderId: string | null;
    savedSearchId: string | null;
    interestingId: string | null;
    viewId: string | null;
}

interface DropTargetHost {
    dragging: DragHost['dragging'];
    dragTargetEl: HTMLElement | null;
    libraryData: { feeds: Feed[] };
}

/**
 * Resolve the drop target from the row the indicator is on, not the raw event
 * target: auto-scroll can move the list under a stationary pointer, and an
 * edge drop resolves to the first or last row.
 */
export function resolveDropTarget(host: DropTargetHost, e: DragEvent): ResolvedDropTarget {
    const under = host.dragTargetEl ?? (e.target as HTMLElement);
    const savedSearchId =
        host.dragging?.kind === 'savedSearch'
            ? (under.closest<HTMLElement>('[data-saved-search-id]')?.dataset['savedSearchId'] ?? null)
            : null;
    const interestingId =
        host.dragging?.kind === 'interesting'
            ? (under.closest<HTMLElement>('[data-interesting-id]')?.dataset['interestingId'] ?? null)
            : null;
    const viewId =
        host.dragging?.kind === 'view'
            ? (under.closest<HTMLElement>('[data-view-id]')?.dataset['viewId'] ?? null)
            : null;
    const folderId = dropFolderId(host.dragging?.kind ?? null, under, host.libraryData.feeds);
    return { folderId, savedSearchId, interestingId, viewId };
}

export function dropFolderId(
    draggingKind: 'folder' | 'feed' | 'savedSearch' | 'interesting' | 'view' | null,
    target: HTMLElement | null,
    libraryFeeds: Feed[],
): string | null {
    if (draggingKind === 'savedSearch' || draggingKind === 'interesting' || draggingKind === 'view') return null;
    const selector =
        draggingKind === 'feed'
            ? '[data-folder-id], [data-feed-id], [data-interesting-id]'
            : '[data-folder-id], [data-interesting-id]';
    const el = target?.closest<HTMLElement>(selector) ?? null;
    if (el?.dataset['folderId']) return el.dataset['folderId'];
    if (el?.dataset['interestingId']) return el.dataset['interestingId'];
    if (el?.dataset['feedId']) {
        const feed = libraryFeeds.find((f) => f.id === el.dataset['feedId']);
        return feed?.folderIds[0] ?? null;
    }
    return null;
}
