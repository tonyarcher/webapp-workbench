import { orderedInterestingFolderIds } from '../../../services/interests/interesting-settings';
import { BEST_OF_INTERESTING_ID, BEST_OF_INTERESTING_TITLE } from '../../article-list/view/article-list-view-scope';
import type { Folder, View } from '../../../packages/core/types';
import { append, el } from '../render/source-list-dom';
import { interestingFolderRowKey } from '../render/source-list-row-options';
import { sectionVisible } from '../render/source-list-sections';

/** Narrow host surface the Interesting section needs. */
export interface InterestingSectionHost {
    interestingShadow: Record<string, true>;
    interestingOrder: string[];
    interestingUnreadOnly?: boolean;
    sidebarSections?: Record<string, boolean> | undefined;
    collapsed: Record<string, boolean>;
    toggleInterestingSection(): void;
    onOpenMenu(e: MouseEvent): void;
    menuIcon(): Node;
    interestingCount(folderId: string): number | undefined;
    isActive(view: View): boolean;
    select(view: View): void;
    onDragStart(e: DragEvent, kind: 'folder' | 'feed' | 'savedSearch' | 'interesting' | 'view', id: string): void;
}

/**
 * One Interesting row. The visible text carries the folder title so every row
 * is distinct: "Interesting in Tech", "Interesting in Sport".
 */
function interestingRow(
    host: InterestingSectionHost,
    folder: Folder,
    active: boolean,
    count: number | undefined,
): HTMLElement {
    const name = `Interesting in ${folder.title}`;
    const row = el('div', `item${active ? ' active' : ''}${count === 0 ? ' empty' : ''}`);
    row.setAttribute('data-interesting-id', folder.id);
    row.draggable = true;
    row.addEventListener('dragstart', (e) => host.onDragStart(e, 'interesting', folder.id));
    row.addEventListener('click', () => host.select({ kind: 'interesting', id: folder.id }));
    row.appendChild(interestingOpenButton(name, count, () => host.select({ kind: 'interesting', id: folder.id })));
    return row;
}

function interestingOpenButton(name: string, count: number | undefined, onSelect: () => void): HTMLButtonElement {
    const open = el('button', 'item-open');
    open.setAttribute('aria-label', name);
    open.title = name;
    open.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect();
    });
    append(open, el('span', 'label', name));
    // A fuzzy aggregate may legitimately be zero; show it rather than making
    // the badge (and the row's only status cue) vanish.
    if (count !== undefined) append(open, el('span', 'badge', count));
    return open;
}

function enabledFolders(host: InterestingSectionHost, folders: Folder[]): Folder[] {
    const ids = orderedInterestingFolderIds(host.interestingShadow, folders, host.interestingOrder);
    const folderById = new Map(folders.map((folder) => [folder.id, folder]));
    return ids.map((id) => folderById.get(id)).filter((folder): folder is Folder => !!folder);
}

function chev(expanded: boolean): HTMLElement {
    const chevron = el('span', 'chev', expanded ? '\u25BE' : '\u25B8');
    chevron.setAttribute('aria-hidden', 'true');
    return chevron;
}

function chevToggle(expanded: boolean, label: string, onToggle: () => void): HTMLButtonElement {
    const toggle = el('button', 'chev-btn');
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-label', label);
    toggle.appendChild(chev(expanded));
    toggle.addEventListener('click', onToggle);
    return toggle;
}

function interestingLabelRow(host: InterestingSectionHost, collapsed: boolean): HTMLElement {
    const labelRow = el('div', 'section-row');
    labelRow.setAttribute('data-view-id', 'interesting');
    labelRow.draggable = true;
    labelRow.addEventListener('dragstart', (e) => host.onDragStart(e, 'view', 'interesting'));
    const options = el('button', 'pin-btn');
    options.setAttribute('aria-label', 'Interesting options');
    options.appendChild(host.menuIcon());
    options.addEventListener('click', (e) => host.onOpenMenu(e));
    append(
        labelRow,
        chevToggle(!collapsed, collapsed ? 'Expand Interesting section' : 'Collapse Interesting section', () =>
            host.toggleInterestingSection(),
        ),
        el('span', 'section-label', 'Interesting'),
        options,
    );
    return labelRow;
}
function bestRow(host: InterestingSectionHost, count: number | undefined): HTMLElement {
    const row = el('div', `item${host.isActive({ kind: 'interesting', id: BEST_OF_INTERESTING_ID }) ? ' active' : ''}`);
    row.setAttribute('data-interesting-id', BEST_OF_INTERESTING_ID);
    row.appendChild(
        interestingOpenButton(BEST_OF_INTERESTING_TITLE, count, () =>
            host.select({ kind: 'interesting', id: BEST_OF_INTERESTING_ID }),
        ),
    );
    return row;
}

/**
 * The Interesting section always renders, even with no folders enabled, so
 * the include list is reachable and the header never vanishes.
 */
export function renderInterestingSection(host: InterestingSectionHost, folders: Folder[]): DocumentFragment {
    const enabled = enabledFolders(host, folders);
    // The section's unread toggle only decides whether a folder with zero
    // unread stays visible as a greyed-out row. It does not filter the list.
    const showEmpty = host.interestingUnreadOnly === false;
    const collapsed = host.collapsed['__interesting__'] === true;
    const fragment = document.createDocumentFragment();
    fragment.appendChild(interestingLabelRow(host, collapsed));
    if (!collapsed) {
        if (enabled.length && sectionVisible(host.sidebarSections, BEST_OF_INTERESTING_ID)) {
            const counts = enabled.map((folder) => host.interestingCount(folder.id)).filter((n) => n !== undefined);
            const total = counts.length ? counts.reduce((sum, n) => sum + (n ?? 0), 0) : undefined;
            fragment.appendChild(bestRow(host, total));
        }
        for (const folder of enabled) {
            if (!sectionVisible(host.sidebarSections, interestingFolderRowKey(folder.id))) continue;
            const count = host.interestingCount(folder.id);
            if (count === 0 && !showEmpty) continue;
            const active = host.isActive({ kind: 'interesting', id: folder.id });
            fragment.appendChild(interestingRow(host, folder, active, count));
        }
    }
    return fragment;
}
