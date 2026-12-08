import { PopoverMenu, type MenuAnchor } from '../menu-popover';
import styles from './saved-search-menu.css?inline';

export class SavedSearchMenu extends HTMLElement {
    private open = false;
    private _anchor: MenuAnchor | null = null;
    private _alert = false;
    private _alertPush = true;
    private root: HTMLDivElement | null = null;

    get alert(): boolean {
        return this._alert;
    }
    set alert(v: boolean) {
        if (this._alert === v) return;
        this._alert = v;
        this.paint();
    }

    get alertPush(): boolean {
        return this._alertPush;
    }
    set alertPush(v: boolean) {
        if (this._alertPush === v) return;
        this._alertPush = v;
        this.paint();
    }

    get anchor() {
        return this._anchor;
    }
    set anchor(v: MenuAnchor | null) {
        this._anchor = v;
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

    private paint() {
        if (!this.root) return;
        const open = this.open;
        this.root.replaceChildren();
        if (open) {
            const actions = document.createElement('div');
            actions.className = 'actions';
            const rename = document.createElement('button');
            rename.className = 'action';
            rename.textContent = 'Rename';
            rename.addEventListener('click', () =>
                this.dispatchEvent(new CustomEvent('rename', { bubbles: true, composed: true })),
            );
            actions.appendChild(rename);
            const alert = document.createElement('button');
            alert.className = 'action';
            alert.textContent = this._alert ? 'Remove alert' : 'Make alert';
            alert.addEventListener('click', () =>
                this.dispatchEvent(
                    new CustomEvent('toggle-alert', { detail: !this._alert, bubbles: true, composed: true }),
                ),
            );
            actions.appendChild(alert);
            if (this._alert) {
                const push = document.createElement('button');
                push.className = 'action';
                push.textContent = this._alertPush ? 'Push notifications: On' : 'Push notifications: Off';
                push.addEventListener('click', () =>
                    this.dispatchEvent(
                        new CustomEvent('toggle-alert-push', {
                            detail: !this._alertPush,
                            bubbles: true,
                            composed: true,
                        }),
                    ),
                );
                actions.appendChild(push);
            }
            const del = document.createElement('button');
            del.className = 'action danger';
            del.textContent = 'Delete';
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

customElements.define('saved-search-menu', SavedSearchMenu);
