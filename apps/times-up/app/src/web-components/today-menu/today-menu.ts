import { PopoverMenu, type MenuAnchor } from '../menu-popover';
import { DEFAULT_PER_FOLDER, PER_FOLDER_OPTIONS, type TodaySettings } from '../../services/brief/today-settings';
import type { Folder } from '../../packages/core/types';
import styles from './today-menu.css?inline';

export class TodayMenu extends HTMLElement {
    private _open = false;
    private _anchor: MenuAnchor | null = null;
    private _folders: Folder[] = [];
    private _settings: TodaySettings = {
        excludedFolderIds: [],
        perFolder: DEFAULT_PER_FOLDER,
        unreadOnly: true,
        listView: 'medium',
        interestingFirst: false,
    };
    private root: HTMLDivElement | null = null;

    get open(): boolean {
        return this._open;
    }
    set open(v: boolean) {
        this._open = v;
        this.paint();
    }
    get anchor(): MenuAnchor | null {
        return this._anchor;
    }
    set anchor(v: MenuAnchor | null) {
        this._anchor = v;
        this.paint();
    }
    get folders(): Folder[] {
        return this._folders;
    }
    set folders(v: Folder[]) {
        this._folders = Array.isArray(v) ? v : [];
        this.paint();
    }
    get settings(): TodaySettings {
        return this._settings;
    }
    set settings(v: TodaySettings) {
        this._settings = v ?? this._settings;
        this.paint();
    }

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'menu';
        shadow.appendChild(this.root);
        this.paint();
    }

    private excludedSet(): Set<string> {
        return new Set(this._settings.excludedFolderIds ?? []);
    }

    private emit(next: TodaySettings): void {
        this._settings = next;
        this.dispatchEvent(new CustomEvent('settings-change', { bubbles: true, composed: true, detail: next }));
        this.paint();
    }

    private onClose(): void {
        this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    }

    private paint(): void {
        if (!this.root) return;
        const open = this._open;
        this.root.replaceChildren();
        if (!open) {
            PopoverMenu.forNode(this.root, () => this.onClose()).sync(false, this._anchor);
            return;
        }
        const head = document.createElement('div');
        head.className = 'head';
        const title = document.createElement('h2');
        title.textContent = 'Today options';
        head.appendChild(title);
        this.root.appendChild(head);
        const body = document.createElement('div');
        body.className = 'body';
        body.appendChild(this.perFolderSection());
        body.appendChild(this.folderSection());
        body.appendChild(this.interestingSection());
        this.root.appendChild(body);
        PopoverMenu.forNode(this.root, () => this.onClose()).sync(true, this._anchor);
    }

    private perFolderSection(): HTMLElement {
        const section = document.createElement('div');
        section.className = 'section';
        const heading = document.createElement('h3');
        heading.textContent = 'Articles per folder';
        section.appendChild(heading);
        const select = document.createElement('select');
        select.className = 'per-folder';
        for (const opt of PER_FOLDER_OPTIONS) {
            const option = document.createElement('option');
            option.value = String(opt);
            option.textContent = String(opt);
            if (opt === this._settings.perFolder) option.selected = true;
            select.appendChild(option);
        }
        select.addEventListener('change', () => this.emit({ ...this._settings, perFolder: Number(select.value) }));
        section.appendChild(select);
        return section;
    }

    private folderSection(): HTMLElement {
        const section = document.createElement('div');
        section.className = 'section';
        const heading = document.createElement('h3');
        heading.textContent = 'Folders to include';
        section.appendChild(heading);
        const list = document.createElement('div');
        list.className = 'folder-list';
        const excluded = this.excludedSet();
        if (!this._folders.length) {
            const hint = document.createElement('div');
            hint.className = 'hint';
            hint.textContent = 'No folders yet.';
            list.appendChild(hint);
        }
        for (const folder of this._folders) {
            const label = document.createElement('label');
            label.className = 'folder-opt';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = !excluded.has(folder.id);
            box.addEventListener('change', () => {
                const nextExcluded = new Set(this._settings.excludedFolderIds);
                if (box.checked) nextExcluded.delete(folder.id);
                else nextExcluded.add(folder.id);
                this.emit({ ...this._settings, excludedFolderIds: [...nextExcluded] });
            });
            label.appendChild(box);
            const text = document.createElement('span');
            text.className = 'label';
            text.textContent = folder.title;
            label.appendChild(text);
            list.appendChild(label);
        }
        section.appendChild(list);
        return section;
    }

    private interestingSection(): HTMLElement {
        const section = document.createElement('div');
        section.className = 'section';
        const label = document.createElement('label');
        label.className = 'folder-opt';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = this._settings.interestingFirst === true;
        box.addEventListener('change', () => this.emit({ ...this._settings, interestingFirst: box.checked }));
        label.appendChild(box);
        const text = document.createElement('span');
        text.className = 'label';
        text.textContent = 'Put interesting first';
        label.appendChild(text);
        section.appendChild(label);
        return section;
    }
}

customElements.define('today-menu', TodayMenu);
