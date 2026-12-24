import { PopoverMenu, type MenuAnchor } from '../menu-popover';
import styles from './feed-list-menu.css?inline';

export interface FeedListSection {
    key: string;
    label: string;
    visible: boolean;
    group?: string | undefined;
}

export class FeedListMenu extends HTMLElement {
    private _open = false;
    private _anchor: MenuAnchor | null = null;
    private _sections: FeedListSection[] = [];
    private root: HTMLDivElement | null = null;

    get sections(): FeedListSection[] {
        return this._sections;
    }
    set sections(value: FeedListSection[]) {
        this._sections = value;
        this.paint();
    }

    get open(): boolean {
        return this._open;
    }
    set open(v: boolean) {
        this._open = v;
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
        const open = this._open;
        this.root.replaceChildren();
        if (open) {
            const actions = document.createElement('div');
            actions.className = 'actions';
            let lastGroup: string | undefined;
            for (const section of this._sections) {
                if (section.group !== undefined && section.group !== lastGroup) {
                    const heading = document.createElement('h3');
                    heading.className = 'group-title';
                    heading.textContent = section.group;
                    actions.appendChild(heading);
                    lastGroup = section.group;
                }
                const row = document.createElement('label');
                row.className = 'action';
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.checked = section.visible;
                box.setAttribute('aria-label', `Show ${section.label}`);
                box.addEventListener('change', () => {
                    this.dispatchEvent(
                        new CustomEvent('section-toggle', {
                            detail: { key: section.key, visible: box.checked },
                            bubbles: true,
                            composed: true,
                        }),
                    );
                });
                row.appendChild(box);
                row.appendChild(document.createTextNode(section.label));
                actions.appendChild(row);
            }
            this.root.appendChild(actions);
        }
        PopoverMenu.forNode(this.root, () =>
            this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })),
        ).sync(open, this._anchor);
    }
}

customElements.define('feed-list-menu', FeedListMenu);
