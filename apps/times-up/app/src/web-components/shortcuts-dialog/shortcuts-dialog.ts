import { LIST_SHORTCUTS_HELP, OVERLAY_SHORTCUTS_HELP, type ShortcutHelp } from '../../services/reading/shortcuts';
import styles from './shortcuts-dialog.css?inline';

/** Short views guide plus the shortcut tables shared with handlers and tests. */
const VIEWS: ShortcutHelp[] = [
    { keys: 'All', action: 'The full article list, with sort and view controls.' },
    { keys: 'Today', action: 'One capped section per folder for today’s articles.' },
    { keys: 'Alerts', action: 'Unread hits for saved searches you flagged as alerts.' },
    { keys: 'Feed health', action: 'Status, recent volume and removal for your feeds.' },
    { keys: 'Search', action: 'Full article list filtered by words, with a headline-only scope.' },
    { keys: 'Organize', action: 'Folders, feeds, import and three export formats.' },
];

const BROWSER_SURFACES: ShortcutHelp[] = [
    {
        keys: 'Install',
        action: 'Use the browser install option (address-bar icon or menu) where offered; on iPhone and iPad use Share, then Add to Home Screen. Installed apps launch standalone and work offline.',
    },
    {
        keys: 'Notifications',
        action: 'Need browser permission and OS support. Alerts arrive in open tabs, and by push on subscribed devices; quiet hours follow the device clock.',
    },
    {
        keys: 'App icon',
        action: 'Uses the browser badge when supported, otherwise a count drawn over the favicon. Turn it off in Browser surfaces.',
    },
    {
        keys: 'Background refresh',
        action: 'Depends on browser Sync APIs and a still-fresh sign-in. Closed tabs refresh only on a push wake or shortly after closing; the open tab keeps its foreground sync loop.',
    },
];

export class ShortcutsDialog extends HTMLElement {
    private _open = false;
    private root: HTMLDivElement | null = null;

    get open(): boolean {
        return this._open;
    }
    set open(value: boolean) {
        if (this._open === value) return;
        this._open = value;
        if (value) this.setAttribute('open', '');
        else this.removeAttribute('open');
        if (this.isConnected) this.paint();
    }

    private onKeyDown = (e: KeyboardEvent): void => {
        if (e.key !== 'Escape' || !this._open) return;
        e.stopPropagation();
        this.close();
    };

    private onClick = (e: MouseEvent): void => {
        if (!this._open) return;
        const path = e.composedPath();
        const panel = this.shadowRoot?.querySelector('.dialog');
        if (panel && path.includes(panel)) return;
        this.close();
    };

    private close(): void {
        this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    }

    connectedCallback(): void {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'dialog';
        shadow.appendChild(this.root);
        document.addEventListener('keydown', this.onKeyDown, true);
        this.addEventListener('click', this.onClick);
        this.paint();
    }

    disconnectedCallback(): void {
        document.removeEventListener('keydown', this.onKeyDown, true);
        this.removeEventListener('click', this.onClick);
    }

    private rows(title: string, items: ShortcutHelp[]): HTMLElement {
        const section = document.createElement('section');
        section.className = 'section';
        const h = document.createElement('h3');
        h.textContent = title;
        section.appendChild(h);
        for (const item of items) {
            const row = document.createElement('div');
            row.className = 'row';
            const key = document.createElement('kbd');
            key.textContent = item.keys;
            const action = document.createElement('span');
            action.textContent = item.action;
            row.append(key, action);
            section.appendChild(row);
        }
        return section;
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        if (!this._open) {
            this.root.style.display = 'none';
            return;
        }
        this.root.style.display = '';
        const h = document.createElement('h2');
        h.textContent = 'Help & shortcuts';
        this.root.appendChild(h);
        this.root.appendChild(this.rows('Views', VIEWS));
        this.root.appendChild(this.rows('Browser surfaces', BROWSER_SURFACES));
        this.root.appendChild(this.rows('Article list', LIST_SHORTCUTS_HELP));
        this.root.appendChild(this.rows('Open article', OVERLAY_SHORTCUTS_HELP));
        const foot = document.createElement('div');
        foot.className = 'foot';
        const close = document.createElement('button');
        close.className = 'btn primary';
        close.textContent = 'Close';
        close.addEventListener('click', () => this.close());
        foot.appendChild(close);
        this.root.appendChild(foot);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'shortcuts-dialog': ShortcutsDialog;
    }
}

customElements.define('shortcuts-dialog', ShortcutsDialog);
