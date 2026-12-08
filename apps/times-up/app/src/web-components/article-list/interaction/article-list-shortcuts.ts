import { listShortcut } from '../../../services/reading/shortcuts';
import { isModalOpen } from '../../../services/reading/modal-guard';
import type { Article, ListViewType } from '../../../packages/core/types';

export interface CursorHost {
    active: boolean;
    items: Article[];
    cursor: number;
    openArticle(article: Article): Promise<void>;
}

function isKeyHandlingIgnored(e: KeyboardEvent, host: CursorHost): boolean {
    if (!host.active) return true;
    if (e.key !== 'j' && e.key !== 'k') return true;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (isModalOpen()) return true;
    if (!host.items.length) return true;
    return false;
}

function nextCursorIndex(key: string, cursor: number, length: number): number {
    return Math.max(0, Math.min(cursor + (key === 'j' ? 1 : -1), length - 1));
}

export function handleCursorKey(host: CursorHost, e: KeyboardEvent): void {
    if (isKeyHandlingIgnored(e, host)) return;
    e.preventDefault();
    const next = nextCursorIndex(e.key, host.cursor, host.items.length);
    host.cursor = next;
    const article = host.items[next];
    if (article) void host.openArticle(article);
}

/** Typing or an open modal dialog: shortcuts stay out of the way. Native
 * dialogs live in shadow roots where document queries cannot see them, so
 * open dialogs announce themselves through the modal guard instead. */
function isShortcutIgnored(e: KeyboardEvent): boolean {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return isModalOpen();
}

export interface ListKeyHost extends CursorHost {
    toggleStarCursor(): void;
    toggleUnread(): void;
    onRefresh(): Promise<unknown>;
    setListView(view: ListViewType): void;
    toggleSelectCursor(): void;
    showShortcuts(): void;
}

/** Single-key shortcuts for the list. j/k keep their cursor behavior. */
export function handleListKey(host: ListKeyHost, e: KeyboardEvent): void {
    if (!host.active) return;
    if (e.key === 'j' || e.key === 'k') {
        handleCursorKey(host, e);
        return;
    }
    if (isShortcutIgnored(e)) return;
    const action = listShortcut(e.key);
    if (action === null || !host.items.length) return;
    e.preventDefault();
    switch (action) {
        case 'star':
            host.toggleStarCursor();
            break;
        case 'unread':
            host.toggleUnread();
            break;
        case 'refresh':
            void host.onRefresh();
            break;
        case 'view-detailed':
            host.setListView('detailed');
            break;
        case 'view-headline':
            host.setListView('headline');
            break;
        case 'view-cards':
            host.setListView('cards');
            break;
        case 'view-slideshow':
            host.setListView('slideshow');
            break;
        case 'select':
            host.toggleSelectCursor();
            break;
        case 'help':
            host.showShortcuts();
            break;
    }
}
