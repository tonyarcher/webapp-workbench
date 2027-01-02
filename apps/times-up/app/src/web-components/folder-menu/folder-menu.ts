import { PopoverMenu } from '../menu-popover';
import styles from './folder-menu.css?inline';

export class FolderMenu extends HTMLElement {
    private _folder: { id: string; title: string } | null = null;
    private _open = false;
    private _anchor: { x: number; y: number } | null = null;
    private _unreadOnly = false;
    private _ignored = false;
    private root: HTMLDivElement | null = null;

    get folder() {
        return this._folder;
    }
    set folder(v) {
        this._folder = v;
        this.paint();
    }
    get open() {
        return this._open;
    }
    set open(v) {
        this._open = v;
        this.paint();
    }
    get anchor() {
        return this._anchor;
    }
    set anchor(v) {
        this._anchor = v;
        this.paint();
    }
    get unreadOnly() {
        return this._unreadOnly;
    }
    set unreadOnly(v) {
        this._unreadOnly = v;
        this.paint();
    }
    get ignored() {
        return this._ignored;
    }
    set ignored(v) {
        this._ignored = v;
        this.paint();
    }

    connectedCallback() {
        const sh = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        sh.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'menu';
        sh.appendChild(this.root);
        this.paint();
    }

    private paint() {
        if (!this.root) return;
        const open = this._open && this._folder !== null;
        this.root.replaceChildren();
        if (open) {
            const actions = document.createElement('div');
            actions.className = 'actions';
            const refresh = document.createElement('button');
            refresh.className = 'action';
            refresh.textContent = 'Refresh folder';
            refresh.addEventListener('click', () =>
                this.dispatchEvent(new CustomEvent('refresh', { bubbles: true, composed: true })),
            );
            actions.appendChild(refresh);
            const toggleUnread = document.createElement('label');
            toggleUnread.className = 'action';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = this._unreadOnly;
            cb.addEventListener('change', () =>
                this.dispatchEvent(
                    new CustomEvent('unread-only-change', {
                        bubbles: true,
                        composed: true,
                        detail: cb.checked,
                    }),
                ),
            );
            toggleUnread.appendChild(cb);
            toggleUnread.appendChild(document.createTextNode(' Hide read'));
            actions.appendChild(toggleUnread);
            const toggleIgnored = document.createElement('label');
            toggleIgnored.className = 'action';
            const ignoreBox = document.createElement('input');
            ignoreBox.type = 'checkbox';
            ignoreBox.checked = this._ignored;
            ignoreBox.addEventListener('change', () =>
                this.dispatchEvent(new CustomEvent('ignore', { bubbles: true, composed: true })),
            );
            toggleIgnored.appendChild(ignoreBox);
            toggleIgnored.appendChild(document.createTextNode(' Exclude from analytics & training'));
            actions.appendChild(toggleIgnored);
            const del = document.createElement('button');
            del.className = 'action danger';
            del.textContent = 'Delete folder';
            del.addEventListener('click', () =>
                this.dispatchEvent(new CustomEvent('delete', { bubbles: true, composed: true })),
            );
            actions.appendChild(del);
            this.root.appendChild(actions);
        }
        PopoverMenu.forNode(this.root, () =>
            this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })),
        ).sync(open, this._anchor);
    }
}

customElements.define('folder-menu', FolderMenu);
