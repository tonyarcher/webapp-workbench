import { PopoverMenu, type MenuAnchor } from '../menu-popover';
import styles from './feed-list-menu.css?inline';

export class FeedListMenu extends HTMLElement {
    private open = false;
    private _anchor: MenuAnchor | null = null;
    private root: HTMLDivElement | null = null;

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
            const add = document.createElement('button');
            add.className = 'action';
            add.textContent = 'Add feed';
            add.addEventListener('click', () =>
                this.dispatchEvent(new CustomEvent('add-feed', { bubbles: true, composed: true })),
            );
            actions.appendChild(add);
            const close = document.createElement('button');
            close.className = 'action';
            close.textContent = 'Close';
            close.addEventListener('click', () =>
                this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })),
            );
            actions.appendChild(close);
            this.root.appendChild(actions);
        }
        PopoverMenu.forNode(this.root, () =>
            this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })),
        ).sync(open, this._anchor);
    }
}

customElements.define('feed-list-menu', FeedListMenu);
