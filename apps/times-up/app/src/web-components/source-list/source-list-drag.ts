import { moveFeed, reorderFolders, reorderSavedSearches } from '../../mutations';
import type { Feed } from '../../types';

interface DragHost {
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

export function handleDragOver(host: DragHost & { shadowRoot: ShadowRoot | null }, e: DragEvent) {
    if (!host.dragging) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const kind = host.dragging.kind;
    const selector =
        kind === 'feed'
            ? '[data-folder-id], [data-feed-id], [data-no-folder]'
            : kind === 'folder'
              ? '[data-folder-id]'
              : kind === 'savedSearch'
                ? '[data-saved-search-id]'
                : kind === 'view'
                  ? '[data-view-id]'
                  : '[data-interesting-id]';
    const target =
        (e.target as HTMLElement).closest<HTMLElement>(selector) ??
        (host.shadowRoot?.querySelector('.nav') as HTMLElement | null);
    const ordered = kind === 'view' || kind === 'interesting' || kind === 'savedSearch';
    const side = ordered && target?.hasAttribute('data-view-id') === true ? lineSide(target, e.clientY) : null;
    const interestingSide =
        ordered && target?.hasAttribute('data-interesting-id') === true ? lineSide(target, e.clientY) : null;
    const savedSide =
        ordered && target?.hasAttribute('data-saved-search-id') === true ? lineSide(target, e.clientY) : null;
    const position = side ?? interestingSide ?? savedSide;
    if (host.dragTargetEl !== target) {
        host.dragTargetEl?.classList.remove('drag-over');
        clearLine(host.dragTargetEl);
        host.dragTargetEl = target;
        host.dragPosition = position;
        if (position && target && target !== host.shadowRoot?.querySelector('.nav')) {
            target.classList.add(position === 'before' ? 'drop-before' : 'drop-after');
        } else {
            host.dragTargetEl?.classList.add('drag-over');
        }
    } else if (ordered && target && target !== host.shadowRoot?.querySelector('.nav')) {
        if (host.dragPosition !== position) {
            clearLine(target);
            host.dragPosition = position;
            if (position) target.classList.add(position === 'before' ? 'drop-before' : 'drop-after');
        }
    }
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
    }
}

export function handleClearDragOver(host: DragHost) {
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

export async function handleFolderReorder(
    host: DragHost & { libraryData: { folders: { id: string }[] } },
    folderId: string,
    target: { folderId: string | null },
) {
    const ids = host.libraryData.folders.map((f) => f.id);
    const from = ids.indexOf(folderId);
    if (from < 0) return;
    ids.splice(from, 1);
    const targetId = target.folderId;
    if (targetId && targetId !== folderId) {
        const to = ids.indexOf(targetId);
        ids.splice(to < 0 ? ids.length : to, 0, folderId);
    } else {
        ids.push(folderId);
    }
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
    if (target.folderId && host.collapsed[target.folderId]) host.toggleFolder(target.folderId);
}
