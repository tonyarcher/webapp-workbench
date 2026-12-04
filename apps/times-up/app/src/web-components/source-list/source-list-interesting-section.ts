import { orderedInterestingFolderIds } from '../../services/interesting-settings';
import type { Folder, View } from '../../types';
import { append, el } from './source-list-dom';

/** Narrow host surface the Interesting section needs. */
export interface InterestingSectionHost {
    interestingShadow: Record<string, true>;
    interestingOrder: string[];
    collapsed: Record<string, boolean>;
    toggleInterestingSection(): void;
    onToggleSettings(): void;
    onIncludeFolder(folderId: string, enabled: boolean): void;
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
    const glyph = el('span', 'icon', '\u2661');
    glyph.setAttribute('aria-hidden', 'true');
    append(open, glyph, el('span', 'label', name));
    if (count && count > 0) append(open, el('span', 'badge', count));
    return open;
}

function enabledFolders(host: InterestingSectionHost, folders: Folder[]): Folder[] {
    const ids = orderedInterestingFolderIds(host.interestingShadow, folders, host.interestingOrder);
    const folderById = new Map(folders.map((folder) => [folder.id, folder]));
    return ids.map((id) => folderById.get(id)).filter((folder): folder is Folder => !!folder);
}

function interestingLabelRow(host: InterestingSectionHost, collapsed: boolean): HTMLElement {
    const labelRow = el('div', 'section-row');
    const label = el('button', 'section-label-btn');
    label.setAttribute('aria-expanded', String(!collapsed));
    const chevron = el('span', 'chev', collapsed ? '\u25B8' : '\u25BE');
    chevron.setAttribute('aria-hidden', 'true');
    append(label, chevron, el('span', undefined, 'Interesting'));
    label.addEventListener('click', () => host.toggleInterestingSection());
    labelRow.appendChild(label);
    return labelRow;
}

/**
 * Include-folder settings. The folder menus no longer carry an Interesting
 * toggle; this list is the one place to choose which folders feed the rows.
 */
function interestingSettings(host: InterestingSectionHost, folders: Folder[]): HTMLElement {
    const open = host.collapsed['__interesting_settings__'] === true;
    const wrap = el('div', 'interesting-settings');
    const toggle = el('button', 'item');
    toggle.setAttribute('aria-expanded', String(open));
    const enabled = Object.keys(host.interestingShadow).length;
    append(toggle, el('span', 'label', `Include folders (${enabled} of ${folders.length})`));
    toggle.addEventListener('click', () => host.onToggleSettings());
    wrap.appendChild(toggle);
    if (!open) return wrap;
    const list = el('div', 'interesting-include');
    for (const folder of folders) {
        const row = el('label', 'item');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = host.interestingShadow[folder.id] === true;
        box.setAttribute('aria-label', `Include ${folder.title} in Interesting`);
        box.addEventListener('change', () => host.onIncludeFolder(folder.id, box.checked));
        append(row, box, el('span', 'label', folder.title));
        list.appendChild(row);
    }
    if (!folders.length) list.appendChild(el('div', 'item empty', 'No folders yet.'));
    wrap.appendChild(list);
    return wrap;
}

/**
 * The Interesting section always renders, even with no folders enabled, so
 * the include list is reachable and the header never vanishes.
 */
export function renderInterestingSection(host: InterestingSectionHost, folders: Folder[]): DocumentFragment {
    const enabled = enabledFolders(host, folders);
    const collapsed = host.collapsed['__interesting__'] === true;
    const fragment = document.createDocumentFragment();
    fragment.appendChild(interestingLabelRow(host, collapsed));
    if (!collapsed) {
        for (const folder of enabled) {
            const active = host.isActive({ kind: 'interesting', id: folder.id });
            fragment.appendChild(interestingRow(host, folder, active, host.interestingCount(folder.id)));
        }
        fragment.appendChild(interestingSettings(host, folders));
    }
    return fragment;
}
