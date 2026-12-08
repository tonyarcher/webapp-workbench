import { navigate } from '../../packages/core/router';
import { applyTheme, getTheme, type Theme } from '../../packages/core/theme';
import { PopoverMenu, type MenuAnchor } from '../menu-popover';
import styles from './account-menu.css?inline';

export interface SavedAccountInfo {
    id: string;
    username: string;
}

const THEMES: Array<{ value: Theme; label: string; glyph: string }> = [
    { value: 'light', label: 'Light', glyph: '☀' },
    { value: 'dark', label: 'Dark', glyph: '◐' },
    { value: 'oled', label: 'Lights Out', glyph: '●' },
];
const CLOSE_CLICK_GRACE_MS = 250;

export interface AccountMenuHost {
    username: string | null;
    accounts?: SavedAccountInfo[];
    activeAccountId?: string | null;
    openPalette(): void;
    onShowShortcuts(): void;
    onSignOut(): void;
    onSignOutAll?(): void;
    onAddAccount?(): void;
    onSwitchAccount?(id: string): void;
}

/** Google-style account chip: identity and account actions in one top-right menu. */
export class AccountMenu extends HTMLElement {
    private _open = false;
    private _anchor: MenuAnchor | null = null;
    private _host: AccountMenuHost | null = null;
    private menuEl: HTMLDivElement | null = null;
    private root: HTMLDivElement | null = null;
    private lastCloseAt = -Infinity;

    get host(): AccountMenuHost | null {
        return this._host;
    }
    set host(value: AccountMenuHost | null) {
        this._host = value;
        this.paint();
    }

    get open(): boolean {
        return this._open;
    }
    set open(value: boolean) {
        if (this._open === value) return;
        this._open = value;
        this.paint();
    }

    get anchor(): MenuAnchor | null {
        return this._anchor;
    }
    set anchor(value: MenuAnchor | null) {
        this._anchor = value;
        this.paint();
    }

    connectedCallback(): void {
        if (this.root) return;
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'account';
        shadow.appendChild(this.root);
        this.paint();
    }

    private close(): void {
        this.lastCloseAt = performance.now();
        this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    }

    private action(label: string, glyph: string, run: () => void): HTMLButtonElement {
        const button = document.createElement('button');
        button.className = 'action';
        button.type = 'button';
        button.append(document.createTextNode(`${glyph}  ${label}`));
        button.addEventListener('click', () => {
            this.close();
            run();
        });
        return button;
    }

    private themeAction(value: Theme, label: string, glyph: string): HTMLButtonElement {
        const button = this.action(label, glyph, () => applyTheme(value));
        button.setAttribute('aria-pressed', String(getTheme() === value));
        return button;
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        const name = this._host?.username ?? '';
        const trigger = document.createElement('button');
        trigger.className = 'chip';
        trigger.type = 'button';
        trigger.setAttribute('aria-label', `Account${name ? `: ${name}` : ''}`);
        trigger.setAttribute('aria-expanded', String(this._open));
        const avatar = document.createElement('span');
        avatar.className = 'avatar';
        avatar.textContent = (name.trim()[0] ?? '?').toUpperCase();
        const label = document.createElement('span');
        label.className = 'name';
        label.textContent = name || 'Account';
        trigger.append(avatar, label);
        trigger.addEventListener('click', (e) => {
            // Native popover light-dismiss can run before this click. Ignore
            // that same interaction so a second profile click stays closed.
            if (performance.now() - this.lastCloseAt < CLOSE_CLICK_GRACE_MS) return;
            if (this._open) {
                this.close();
                return;
            }
            this.dispatchEvent(
                new CustomEvent('open-account', {
                    detail: PopoverMenu.anchorFromEvent(e as MouseEvent),
                    bubbles: true,
                    composed: true,
                }),
            );
        });
        this.root.appendChild(trigger);

        if (!this._open) {
            if (this.menuEl) PopoverMenu.forNode(this.menuEl, () => this.close()).sync(false, null);
            return;
        }
        const menu = document.createElement('div');
        menu.className = 'menu';
        const head = document.createElement('div');
        head.className = 'menu-head';
        head.append(avatar.cloneNode(true), document.createTextNode(name || 'Account'));
        menu.appendChild(head);

        const accounts = this._host?.accounts ?? [];
        const activeId = this._host?.activeAccountId ?? null;
        const otherAccounts = accounts.filter((account) => account.id !== activeId);
        if (otherAccounts.length > 0 || this._host?.onAddAccount) {
            const accountsLabel = document.createElement('div');
            accountsLabel.className = 'menu-label';
            accountsLabel.textContent = 'Accounts';
            menu.appendChild(accountsLabel);
            for (const account of otherAccounts) {
                const button = this.action(account.username, '👤', () => this._host?.onSwitchAccount?.(account.id));
                button.classList.add('account-switch');
                menu.appendChild(button);
            }
            if (this._host?.onAddAccount) {
                menu.appendChild(this.action('Add account', '+', () => this._host?.onAddAccount?.()));
            }
        }

        const themeLabel = document.createElement('div');
        themeLabel.className = 'menu-label';
        themeLabel.textContent = 'Theme';
        themeLabel.setAttribute('role', 'group');
        themeLabel.setAttribute('aria-label', 'Theme');
        menu.appendChild(themeLabel);
        for (const theme of THEMES) {
            menu.appendChild(this.themeAction(theme.value, theme.label, theme.glyph));
        }
        menu.appendChild(this.action('Settings', '⚙', () => navigate({ kind: 'settings', section: 'general' })));
        menu.appendChild(this.action('Commands', '⌘', () => this._host?.openPalette()));
        menu.appendChild(this.action('Keyboard shortcuts', '?', () => this._host?.onShowShortcuts()));
        const signOut = this.action(accounts.length > 1 ? 'Sign out' : 'Sign out', '↪', () => this._host?.onSignOut());
        signOut.classList.add('danger');
        menu.appendChild(signOut);
        if (accounts.length > 1 && this._host?.onSignOutAll) {
            const signOutAll = this.action('Sign out of all accounts', '⇤', () => this._host?.onSignOutAll?.());
            signOutAll.classList.add('danger');
            menu.appendChild(signOutAll);
        }
        this.root.appendChild(menu);
        this.menuEl = menu;
        PopoverMenu.forNode(menu, () => this.close()).sync(true, this._anchor);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'account-menu': AccountMenu;
    }
}

customElements.define('account-menu', AccountMenu);
