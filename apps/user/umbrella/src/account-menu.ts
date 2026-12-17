import { PopoverMenu, type MenuAnchor } from './menu-popover.ts';
import { THEME_OPTIONS, type ThemeOption, type ThemePreference } from './theme.ts';
import { ACCOUNT_MENU_STYLES } from './account-menu-styles.ts';

export interface SavedAccountInfo {
    id: string;
    username: string;
}

export interface AccountMenuAction {
    label: string;
    glyph: string;
    run: () => void;
    danger?: boolean;
}

export interface AccountMenuHost {
    username: string | null;
    accounts?: SavedAccountInfo[];
    activeAccountId?: string | null;
    /** Current theme preference. Omit to hide the theme picker. */
    theme?: ThemePreference;
    /** Returns the current theme at paint time (preferred over static theme). */
    currentTheme?: () => ThemePreference;
    /** Theme options to show. Defaults to THEME_OPTIONS. */
    themeOptions?: readonly ThemeOption[];
    onThemeChange?: (theme: ThemePreference) => void;
    /** App-specific actions shown after the theme picker. */
    actions?: AccountMenuAction[];
    /** App-specific actions rendered at the bottom of the menu (plug-in point). */
    bottomActions?: AccountMenuAction[];
    /** App-specific plug-in rendered at the bottom of the menu. */
    renderFooter?: (container: HTMLElement) => void;
    onSignIn?: () => void;
    onSignOut: () => void;
    onSignOutAll?: () => void;
    onAddAccount?: () => void;
    onSwitchAccount?: (id: string) => void;
}

const CLOSE_CLICK_GRACE_MS = 250;

/**
 * Account chip with avatar + dropdown menu for theme, account actions,
 * and sign-out. Shared across apps (gateway umbrella).
 */
const HTMLElementBase: typeof HTMLElement =
    typeof globalThis.HTMLElement === 'function' ? globalThis.HTMLElement : (class {} as unknown as typeof HTMLElement);

export class WbAccountMenu extends HTMLElementBase {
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
        style.textContent = ACCOUNT_MENU_STYLES;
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

    private action(label: string, glyph: string, run: () => void, danger = false): HTMLButtonElement {
        const button = document.createElement('button');
        button.className = danger ? 'action danger' : 'action';
        button.type = 'button';
        button.append(document.createTextNode(glyph ? `${glyph}  ${label}` : label));
        button.addEventListener('click', () => {
            this.close();
            run();
        });
        return button;
    }

    private themeAction(value: ThemePreference, label: string, glyph: string): HTMLButtonElement {
        const current = this._host?.currentTheme?.() ?? this._host?.theme;
        const button = this.action(label, glyph, () => this._host?.onThemeChange?.(value));
        button.setAttribute('aria-pressed', String(current === value));
        return button;
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        const name = this._host?.username ?? '';
        const trigger = document.createElement('button');
        trigger.className = name ? 'chip' : 'chip signed-out';
        trigger.type = 'button';
        // Accessible name must contain the visible text (axe
        // label-content-name-mismatch): signed-out shows "Sign in";
        // signed-in shows avatar letter + name, so prefix the name itself.
        trigger.setAttribute('aria-label', name ? `${name} account` : 'Sign in');
        trigger.setAttribute('aria-expanded', String(this._open));

        if (name) {
            const avatar = document.createElement('span');
            avatar.className = 'avatar';
            avatar.textContent = (name.trim()[0] ?? '?').toUpperCase();
            const label = document.createElement('span');
            label.className = 'name';
            label.textContent = name;
            trigger.append(avatar, label);
        } else {
            trigger.textContent = 'Sign in';
        }

        trigger.addEventListener('click', (e) => {
            if (!name && this._host?.onSignIn) {
                this._host.onSignIn();
                return;
            }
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
        const avatar = document.createElement('span');
        avatar.className = 'avatar';
        avatar.textContent = (name.trim()[0] ?? '?').toUpperCase();
        head.append(avatar, document.createTextNode(name || 'Account'));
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

        const themeOptions = this._host?.themeOptions ?? THEME_OPTIONS;
        if (this._host?.onThemeChange) {
            const themeLabel = document.createElement('div');
            themeLabel.className = 'menu-label';
            themeLabel.textContent = 'Theme';
            themeLabel.setAttribute('role', 'group');
            themeLabel.setAttribute('aria-label', 'Theme');
            menu.appendChild(themeLabel);
            for (const theme of themeOptions) {
                menu.appendChild(this.themeAction(theme.value, theme.label, theme.glyph));
            }
        }

        for (const item of this._host?.actions ?? []) {
            menu.appendChild(this.action(item.label, item.glyph, item.run, item.danger));
        }

        const signOutLabel = accounts.length > 1 ? 'Sign out' : 'Sign out';
        const signOut = this.action(signOutLabel, '↪', () => this._host?.onSignOut());
        signOut.classList.add('danger');
        menu.appendChild(signOut);
        if (accounts.length > 1 && this._host?.onSignOutAll) {
            const signOutAll = this.action('Sign out of all accounts', '⇤', () => this._host?.onSignOutAll?.());
            signOutAll.classList.add('danger');
            menu.appendChild(signOutAll);
        }

        const bottomActions = this._host?.bottomActions ?? [];
        const renderFooter = this._host?.renderFooter;
        if (bottomActions.length > 0 || renderFooter) {
            const footer = document.createElement('div');
            footer.className = 'menu-footer';
            for (const item of bottomActions) {
                footer.appendChild(this.action(item.label, item.glyph, item.run, item.danger));
            }
            if (renderFooter) renderFooter(footer);
            menu.appendChild(footer);
        }

        this.root.appendChild(menu);
        this.menuEl = menu;
        PopoverMenu.forNode(menu, () => this.close()).sync(true, this._anchor);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'wb-account-menu': WbAccountMenu;
    }
}

export function registerAccountMenu(): void {
    if (globalThis.customElements?.get('wb-account-menu') === undefined) {
        globalThis.customElements?.define('wb-account-menu', WbAccountMenu);
    }
}

registerAccountMenu();
