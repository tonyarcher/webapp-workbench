import type { View } from '../../../packages/core/types';
import { append, el } from '../render/source-list-dom';
import { openTodayMenuAction } from '../interaction/source-list-menus';
import type { SourceListRenderHost } from '../render/source-list-render';

function itemClass(host: SourceListRenderHost, view: View): string {
    return host.isActive(view) ? 'item active' : 'item';
}

const VIEW_META: Record<string, { glyph: string; label: string }> = {
    all: { glyph: '', label: 'All' },
    today: { glyph: '🗓', label: 'Today' },
    alerts: { glyph: '🔔', label: 'Alerts' },
    frontpage: { glyph: '📰', label: 'Front Page' },
    brief: { glyph: '✨', label: 'Daily Brief' },
    focus: { glyph: '⏱', label: 'Focus session' },
    saved: { glyph: '🔖', label: 'Saved for later' },
    listen: { glyph: '🎧', label: 'Listen queue' },
    notes: { glyph: '📝', label: 'Notes' },
    backgrounder: { glyph: '📰', label: 'Catch me up' },
    boards: { glyph: '📋', label: 'Boards' },
    explore: { glyph: '🧭', label: 'Explore' },
    entities: { glyph: '🗂', label: 'Entities' },
    coverage: { glyph: '⚖', label: 'Coverage' },
    ask: { glyph: '🔎', label: 'Ask your feeds' },
};

function viewOf(key: string): View {
    if (key === 'all') return { kind: 'all' };
    if (key === 'today') return { kind: 'today' };
    if (key === 'alerts') return { kind: 'alerts' };
    if (key === 'frontpage') return { kind: 'frontpage' };
    if (key === 'brief') return { kind: 'brief' };
    if (key === 'focus') return { kind: 'focus' };
    if (key === 'saved') return { kind: 'saved' };
    if (key === 'listen') return { kind: 'listen' };
    if (key === 'notes') return { kind: 'notes' };
    if (key === 'backgrounder') return { kind: 'backgrounder' };
    if (key === 'boards') return { kind: 'boards' };
    if (key === 'explore') return { kind: 'explore' };
    if (key === 'entities') return { kind: 'entities' };
    if (key === 'ask') return { kind: 'ask' };
    return { kind: 'coverage' };
}

/** A draggable static view row. The outer div carries the drop target id and
 * the insertion line; the inner button keeps the open action keyboard-safe. */
export function dropZone(): HTMLElement {
    const zone = el('div', 'drop-zone', 'Drop here to move out of folders');
    zone.setAttribute('data-no-folder', '');
    return zone;
}

export function renderNavError(host: SourceListRenderHost): HTMLElement | null {
    if (!host.library.error) return null;
    const banner = el('div', 'nav-error', 'Could not load feeds. ');
    const retry = el('button', undefined, 'Retry');
    retry.addEventListener('click', () => host.onRetryLibrary());
    banner.appendChild(retry);
    return banner;
}

export function viewRow(host: SourceListRenderHost, key: string, draggable = true): HTMLElement {
    const meta = VIEW_META[key] ?? { glyph: '', label: key };
    const view = viewOf(key);
    const row = el('div', itemClass(host, view));
    row.setAttribute('data-view-id', key);
    row.draggable = draggable;
    if (draggable) row.addEventListener('dragstart', (e) => host.onDragStart(e, 'view', key));
    row.addEventListener('click', () => host.select(view));
    const open = el('button', 'item-open');
    open.addEventListener('click', (e) => {
        e.stopPropagation();
        host.select(view);
    });
    if (key === 'all') {
        append(open, host.icon('all'), el('span', 'label', meta.label));
        if (host.totalUnread > 0) append(open, el('span', 'badge', host.totalUnread));
    } else {
        const glyph = el('span', 'icon', meta.glyph);
        glyph.setAttribute('aria-hidden', 'true');
        append(open, glyph, el('span', 'label', meta.label));
    }
    append(row, open);
    if (key === 'today') {
        const menu = el('button', 'menu-btn');
        menu.title = 'Today options';
        append(menu, host.menuIcon());
        menu.addEventListener('click', (e) => openTodayMenuAction(host, e));
        append(row, menu);
    }
    return row;
}

/** Every static view in stored order; Interesting renders at its stored position. */
export function renderViews(
    host: SourceListRenderHost,
    order: string[],
    renderInteresting: () => Node,
): DocumentFragment {
    const fragment = document.createDocumentFragment();
    for (const key of order) {
        fragment.appendChild(key === 'interesting' ? renderInteresting() : viewRow(host, key));
    }
    return fragment;
}
