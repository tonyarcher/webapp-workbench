import styles from './interesting-menu.css?inline';
import { PopoverMenu, type MenuAnchor } from '../menu-popover';
import type { Folder } from '../../packages/core/types';

/** Which folders feed the Interesting rows, managed from the section header. */
export class InterestingMenu extends HTMLElement {
    private _folders: Folder[] = [];
    private _shadow: Record<string, true> = {};
    private _unreadOnly = true;
    private _open = false;
    private _anchor: MenuAnchor | null = null;
    private root: HTMLDivElement | null = null;

    get folders(): Folder[] {
        return this._folders;
    }
    set folders(v: Folder[]) {
        this._folders = v;
        this.paint();
    }

    get shadow(): Record<string, true> {
        return this._shadow;
    }
    set shadow(v: Record<string, true>) {
        this._shadow = v;
        this.paint();
    }

    get unreadOnly(): boolean {
        return this._unreadOnly;
    }
    set unreadOnly(v: boolean) {
        this._unreadOnly = v;
        this.paint();
    }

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

    connectedCallback(): void {
        const sh = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        sh.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'menu';
        sh.appendChild(this.root);
        this.paint();
    }

    private paint(): void {
        if (!this.root) return;
        const open = this._open;
        this.root.replaceChildren();
        if (open) {
            const head = document.createElement('div');
            head.className = 'head';
            const title = document.createElement('h2');
            title.textContent = 'Include folders';
            head.appendChild(title);
            this.root.appendChild(head);
            const actions = document.createElement('div');
            actions.className = 'actions';
            const unreadRow = document.createElement('label');
            unreadRow.className = 'action';
            const unreadBox = document.createElement('input');
            unreadBox.type = 'checkbox';
            unreadBox.checked = this._unreadOnly;
            unreadBox.setAttribute('aria-label', 'Show unread Interesting only');
            unreadBox.addEventListener('change', () => {
                this.dispatchEvent(
                    new CustomEvent('unread-only-change', {
                        detail: unreadBox.checked,
                        bubbles: true,
                        composed: true,
                    }),
                );
            });
            unreadRow.appendChild(unreadBox);
            unreadRow.appendChild(document.createTextNode(' Show unread only'));
            actions.appendChild(unreadRow);
            if (!this._folders.length) {
                const empty = document.createElement('div');
                empty.className = 'note';
                empty.textContent = 'No folders yet.';
                actions.appendChild(empty);
            }
            for (const folder of this._folders) {
                const row = document.createElement('label');
                row.className = 'action';
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.checked = this._shadow[folder.id] === true;
                box.setAttribute('aria-label', `Include ${folder.title} in Interesting`);
                box.addEventListener('change', () => {
                    this.dispatchEvent(
                        new CustomEvent('include-change', {
                            detail: { id: folder.id, checked: box.checked },
                            bubbles: true,
                            composed: true,
                        }),
                    );
                });
                row.appendChild(box);
                row.appendChild(document.createTextNode(` ${folder.title}`));
                actions.appendChild(row);
            }
            this.root.appendChild(actions);
        }
        PopoverMenu.forNode(this.root, () =>
            this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })),
        ).sync(open, this._anchor);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'interesting-menu': InterestingMenu;
    }
}

customElements.define('interesting-menu', InterestingMenu);
