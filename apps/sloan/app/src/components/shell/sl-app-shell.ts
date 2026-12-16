import { html, LitElement, unsafeCSS } from 'lit';
import type { TemplateResult } from 'lit';
import { history, parsePath, viewToPath } from '../../router';
import type { View } from '../../router';
import { currentUsername, getAccessToken, hasSession, logout, startLogin } from '../../lib/api/auth';
import { AppsButtonElement } from 'gateway-umbrella';
import { appConfig, resolveIdentityBase } from '../../lib/api/config';
import { getQueryClient } from '../../lib/api/queryClient';
import { defineElement } from './define';
import styles from './sl-app-shell.css?inline';

const NAV_ITEMS: Array<{ view: View; label: string }> = [
    { view: { kind: 'dashboard' }, label: 'Dashboard' },
    { view: { kind: 'trade' }, label: 'Trade' },
    { view: { kind: 'portfolio' }, label: 'Portfolio' },
    { view: { kind: 'orders' }, label: 'Orders' },
    { view: { kind: 'settings' }, label: 'Settings' },
];

function takeBootError(): string {
    try {
        const message = sessionStorage.getItem('sl.auth.error');
        if (message) sessionStorage.removeItem('sl.auth.error');
        return message ?? '';
    } catch {
        return '';
    }
}

function viewKey(view: View): string {
    return view.kind === 'trade' ? `trade:${view.symbol ?? ''}` : view.kind;
}

export class SlAppShell extends LitElement {
    static override styles = unsafeCSS(styles);

    static override properties = {
        route: { attribute: false },
        authed: { attribute: false },
        username: { attribute: false },
        authError: { attribute: false },
    };

    route: View = { kind: 'dashboard' };
    authed = hasSession();
    username: string | null = currentUsername();
    authError = takeBootError();

    private unsubscribeHistory: (() => void) | null = null;

    override connectedCallback(): void {
        super.connectedCallback();
        this.route = parsePath(history.location.pathname, history.location.search);
        this.unsubscribeHistory = history.subscribe(({ location }) => {
            this.route = parsePath(location.pathname, location.search);
        });
        window.addEventListener('sl-auth-required', this.onAuthRequired);
        window.addEventListener('sl-auth-changed', this.onAuthChanged);
    }

    override disconnectedCallback(): void {
        window.removeEventListener('sl-auth-required', this.onAuthRequired);
        window.removeEventListener('sl-auth-changed', this.onAuthChanged);
        this.unsubscribeHistory?.();
        this.unsubscribeHistory = null;
        super.disconnectedCallback();
    }

    private onAuthChanged = (): void => {
        this.authed = hasSession();
        this.username = currentUsername();
    };

    private onAuthRequired = (): void => {
        this.resetAccount();
    };

    private resetAccount(): void {
        logout();
        getQueryClient().clear();
        this.authed = false;
        this.username = null;
    }

    private onSignIn(): void {
        this.authError = '';
        startLogin().catch((err: unknown) => {
            this.authError = err instanceof Error ? err.message : 'Sign-in failed';
        });
    }

    private onSignOut(): void {
        this.resetAccount();
    }

    private readonly appsButtonRef = (node: Element): void => {
        if (node instanceof AppsButtonElement) node.accessTokenProvider = () => getAccessToken();
    };

    private isActive(view: View): boolean {
        if (this.route.kind !== view.kind) return false;
        if (view.kind === 'trade' && view.symbol !== undefined)
            return this.route.kind === 'trade' && this.route.symbol === view.symbol;
        return view.kind !== 'trade' || this.route.kind === 'trade';
    }

    private renderNav(): TemplateResult {
        const nav = html`
      <nav class="nav">
        ${NAV_ITEMS.map(
            (item) => html`
            <a
              href="#${viewToPath(item.view)}"
              class="nav-link ${this.isActive(item.view) ? 'active' : ''}"
              @click=${(e: Event) => {
                  e.preventDefault();
                  history.push(viewToPath(item.view));
              }}
              >${item.label}</a
            >
          `,
        )}
        <wb-apps-button ref=${this.appsButtonRef} current-app="sloan" identity-base=${resolveIdentityBase(appConfig().identityBase, location.origin)}></wb-apps-button>
        <span class="nav-user">${this.username ?? ''}</span>
        <button type="button" class="nav-link" @click=${this.onSignOut}>Sign out</button>
      </nav>
    `;
        return nav;
    }

    private renderMain(): TemplateResult {
        const key = viewKey(this.route);
        switch (this.route.kind) {
            case 'dashboard':
                return html`<sl-dashboard-view></sl-dashboard-view>`;
            case 'trade':
                return html`<sl-trade-view .symbol=${this.route.symbol} key=${key}></sl-trade-view>`;
            case 'portfolio':
                return html`<sl-portfolio-view></sl-portfolio-view>`;
            case 'orders':
                return html`<sl-orders-view></sl-orders-view>`;
            case 'settings':
                return html`<sl-settings-view></sl-settings-view>`;
        }
    }

    private renderSignIn(): TemplateResult {
        const signIn = html`
      <div class="shell">
        <main class="content">
          <div class="card">
            <h1>Sloan</h1>
            <p class="muted">Sign in to play with your portfolio.</p>
            <button type="button" @click=${this.onSignIn}>Sign in</button>
            ${this.authError ? html`<div class="error">${this.authError}</div>` : ''}
          </div>
        </main>
      </div>
    `;
        return signIn;
    }

    override render(): TemplateResult {
        if (!this.authed) return this.renderSignIn();
        const shell = html`
      <div class="shell">
        ${this.renderNav()}
        <main class="content">${this.renderMain()}</main>
      </div>
    `;
        return shell;
    }
}

defineElement('sl-app-shell', SlAppShell);
