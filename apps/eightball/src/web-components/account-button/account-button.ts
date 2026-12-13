import { VanillaElement, append, element as make } from '../vanilla-element';
import { beginMastodonLogin, login as commitLogin, logout as commitLogout } from '../../mutations';
import { clearOAuthError, loadOAuthError } from '../../db/oauth';
import { oauthRedirectUri } from 'fediverse-client';
import {
    browserWorkbenchDeps,
    hasWorkbenchSession,
    logoutWorkbench,
    startWorkbenchLogin,
    takeWorkbenchError,
    workbenchUsername,
} from '../../services/workbench/workbench-auth';
import { authQuery, QueryController } from '../../query/query';
import { login as loginRequest } from '../../services/auth';
import type { AuthSession, Software } from '../../types';
import styles from './account-button.css?inline';

export class AccountButton extends VanillaElement {
    static override styles = { cssText: styles };

    private _instance = '';
    private _software: Software = 'unknown';
    private open = false;
    private error = '';
    private busy = false;
    private username = '';
    private password = '';
    private totp = '';

    private readonly authController = new QueryController<AuthSession | null>(this, () => authQuery(this._instance));

    private rendered = false;
    private host!: HTMLDivElement;
    private wbHost: HTMLDivElement | null = null;
    private wbStateKey = '';
    private wbError = '';
    private wbBusy = false;
    private mode = '';
    private dropdown: HTMLFormElement | null = null;
    private errorEl: HTMLParagraphElement | null = null;
    private submitEl: HTMLButtonElement | null = null;

    get instance(): string {
        return this._instance;
    }
    set instance(next: string) {
        if (this._instance === next) return;
        const old = this._instance;
        this._instance = next;
        this.requestUpdate('instance', old);
    }
    get software(): Software {
        return this._software;
    }
    set software(next: Software) {
        if (this._software === next) return;
        const old = this._software;
        this._software = next;
        this.requestUpdate('software', old);
    }

    override connectedCallback(): void {
        super.connectedCallback();
        document.addEventListener('pointerdown', this.onDocumentPointerDown);
        // A finished Mastodon OAuth round trip reports its outcome here.
        const oauthError = loadOAuthError();
        if (oauthError) {
            clearOAuthError();
            this.error = oauthError;
            this.open = true;
        }
        // A finished workbench sign-in (S8) reports its outcome here too.
        const wbError = takeWorkbenchError(browserWorkbenchDeps());
        if (wbError) this.wbError = wbError;
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        document.removeEventListener('pointerdown', this.onDocumentPointerDown);
    }

    /**
     * Stable identity so the listener can be removed; closes the dropdown on
     * outside taps. composedPath() avoids treating shadow-internal clicks as outside.
     */
    private readonly onDocumentPointerDown = (event: PointerEvent): void => {
        if (!this.open) return;
        if (event.composedPath().includes(this)) return;
        this.open = false;
        this.requestUpdate('open', true);
    };

    private readonly onToggle = (): void => {
        this.open = !this.open;
        this.error = '';
        this.requestUpdate('open', !this.open);
    };

    private readonly onUsernameInput = (event: Event): void => {
        this.username = (event.target as HTMLInputElement).value;
        this.error = '';
        this.requestUpdate('error', 'x');
    };
    private readonly onPasswordInput = (event: Event): void => {
        this.password = (event.target as HTMLInputElement).value;
        this.error = '';
        this.requestUpdate('error', 'x');
    };
    private readonly onTotpInput = (event: Event): void => {
        this.totp = (event.target as HTMLInputElement).value;
    };

    private async performLogin(username: string): Promise<void> {
        this.busy = true;
        this.error = '';
        this.requestUpdate('busy', false);
        try {
            const session = await loginRequest(
                this._instance,
                this._software,
                username,
                this.password,
                this.totp.trim() || undefined,
            );
            commitLogin(this._instance, session);
            this.open = false;
            this.username = '';
            this.password = '';
            this.totp = '';
        } catch (e) {
            this.error = e instanceof Error ? e.message : String(e);
        } finally {
            this.busy = false;
        }
        this.requestUpdate('login', null);
    }

    private readonly onSubmit = (event: Event): void => {
        event.preventDefault();
        const username = this.username.trim();
        if (!username || !this.password) {
            this.error = 'Enter your username and password.';
            this.requestUpdate('error', '');
            return;
        }
        void this.performLogin(username);
    };

    /** Mastodon sign-in (B3): register once, then open the instance authorize page. */
    private readonly onMastodonLogin = (): void => {
        if (this.busy) return;
        this.busy = true;
        this.error = '';
        this.requestUpdate('busy', false);
        void (async (): Promise<void> => {
            try {
                const authorizeUrl = await beginMastodonLogin(this._instance, oauthRedirectUri(location.href));
                location.assign(authorizeUrl);
            } catch (e) {
                this.error = e instanceof Error ? e.message : String(e);
                this.busy = false;
                this.requestUpdate('busy', false);
            }
        })();
    };

    /** Workbench sign-in (S8): PKCE redirect through user-api. Independent of the per-instance session below. */
    private readonly onWorkbenchSignIn = (): void => {
        if (this.wbBusy) return;
        this.wbBusy = true;
        this.wbError = '';
        this.requestUpdate('wb-busy', false);
        void (async (): Promise<void> => {
            try {
                const authorizeUrl = await startWorkbenchLogin(browserWorkbenchDeps());
                location.assign(authorizeUrl);
            } catch (e) {
                this.wbError = e instanceof Error ? e.message : String(e);
                this.wbBusy = false;
                this.requestUpdate('wb-busy', false);
            }
        })();
    };

    /** Workbench sign-out only: clears the identity session, never instance sessions. */
    private readonly onWorkbenchSignOut = (): void => {
        void (async (): Promise<void> => {
            const ended = await logoutWorkbench(browserWorkbenchDeps());
            this.wbStateKey = '';
            this.wbError = ended ? '' : 'Sign-out did not reach the identity server. Try again.';
            this.requestUpdate('wb-signout', null);
        })();
    };

    /** Rebuilds the workbench chip when the identity state changes. */
    private syncWorkbench(): void {
        if (!this.wbHost) return;
        const deps = browserWorkbenchDeps();
        const username = workbenchUsername(deps);
        const stateKey = [username ?? '', this.wbError, String(this.wbBusy)].join('|');
        if (stateKey === this.wbStateKey) return;
        this.wbStateKey = stateKey;
        this.wbHost.replaceChildren();
        if (hasWorkbenchSession(deps)) {
            const name = make('span', 'wb-name', username ?? 'Account');
            name.title = 'Signed in to Eightball (workbench identity)';
            const signOut = make('button', 'wb-signout', 'Sign out');
            signOut.addEventListener('click', this.onWorkbenchSignOut);
            append(this.wbHost, name, signOut);
        } else {
            const signIn = make('button', 'wb-signin', this.wbBusy ? 'Opening sign-in…' : 'Sign in to Eightball');
            signIn.disabled = this.wbBusy;
            signIn.addEventListener('click', this.onWorkbenchSignIn);
            this.wbHost.appendChild(signIn);
        }
        if (this.wbError) {
            this.wbHost.appendChild(make('span', 'wb-error', this.wbError));
        }
    }
    private readonly onLogout = (): void => {
        void commitLogout(this._instance);
        this.open = false;
        this.requestUpdate('open', true);
    };

    override render(): void {
        if (!this.rendered) this.build();
        this.syncWorkbench();
        const session = this.authController.value.data;
        const mode = session ? 'in' : this.open ? 'open' : 'out';
        if (mode !== this.mode) {
            this.mode = mode;
            this.host.replaceChildren();
            // The workbench chip lives in the host across mode rebuilds.
            if (this.wbHost) this.host.prepend(this.wbHost);
            this.errorEl = null;
            this.submitEl = null;
            if (session) {
                this.host.classList.add('logged-in');
                const name = make('span', 'account-name', session.username);
                name.title = `Logged in to ${this._instance}`;
                const logout = make('button', 'logout-button', 'Log out');
                logout.addEventListener('click', this.onLogout);
                append(this.host, name, logout);
                this.dropdown = null;
            } else {
                this.host.classList.remove('logged-in');
                const toggle = make('button', 'login-toggle', 'Log in');
                toggle.addEventListener('click', this.onToggle);
                this.host.appendChild(toggle);
                if (mode === 'open') this.buildDropdown();
                else this.dropdown = null;
            }
        }
        if (mode !== 'in') {
            const toggle = this.host.querySelector('.login-toggle') as HTMLButtonElement | null;
            if (toggle) {
                toggle.className = this.open ? 'login-toggle open' : 'login-toggle';
                toggle.setAttribute('aria-expanded', String(this.open));
                toggle.title = this.disabled() ? 'Connect an instance first' : 'Log in to this instance';
                toggle.disabled = this.disabled();
            }
            if (this.errorEl) {
                this.errorEl.textContent = this.error;
                this.errorEl.hidden = !this.error;
            }
            if (this.submitEl) {
                this.submitEl.textContent =
                    this._software === 'mastodon'
                        ? this.busy
                            ? 'Opening sign-in…'
                            : 'Continue to sign in'
                        : this.busy
                          ? 'Logging in…'
                          : 'Log in';
                this.submitEl.disabled = this.busy;
            }
        }
    }

    private disabled(): boolean {
        return this._software === 'unknown' || !this._instance;
    }

    private build(): void {
        this.host = make('div', 'account');
        this.wbHost = make('div', 'wb-row');
        this.host.appendChild(this.wbHost);
        this.renderRoot.appendChild(this.host);
        this.rendered = true;
    }

    private buildDropdown(): void {
        const form = make('form', 'login-dropdown');
        form.addEventListener('submit', this.onSubmit);
        if (this._software === 'mastodon') {
            // Mastodon sign-in (B3): no password field exists in this flow.
            form.addEventListener('submit', (event) => event.preventDefault());
            const hint = make(
                'p',
                'account-hint',
                'Mastodon signs you in on the instance itself. Eightball never sees your password.',
            );
            const error = make('p', 'account-error', this.error);
            error.hidden = !this.error;
            form.appendChild(error);
            this.errorEl = error;
            const submit = make('button', 'login-submit', this.busy ? 'Opening sign-in…' : 'Continue to sign in');
            submit.type = 'button';
            submit.disabled = this.busy;
            submit.addEventListener('click', this.onMastodonLogin);
            append(form, hint, submit);
            this.submitEl = submit;
            this.host.appendChild(form);
            this.dropdown = form;
            return;
        }
        const username = make('input', 'account-username');
        username.type = 'text';
        username.placeholder = 'Username or email';
        username.autocomplete = 'username';
        username.value = this.username;
        username.addEventListener('input', this.onUsernameInput);
        const password = make('input', 'account-password');
        password.type = 'password';
        password.placeholder = 'Password';
        password.autocomplete = 'current-password';
        password.value = this.password;
        password.addEventListener('input', this.onPasswordInput);
        append(form, username, password);
        if (this._software !== 'piefed') {
            const totp = make('input', 'account-totp');
            totp.type = 'text';
            totp.inputMode = 'numeric';
            totp.placeholder = '2FA code (optional)';
            totp.autocomplete = 'one-time-code';
            totp.value = this.totp;
            totp.addEventListener('input', this.onTotpInput);
            form.appendChild(totp);
        }
        const error = make('p', 'account-error', this.error);
        error.hidden = !this.error;
        form.appendChild(error);
        this.errorEl = error;
        const submit = make('button', 'login-submit', this.busy ? 'Logging in…' : 'Log In');
        submit.type = 'submit';
        submit.disabled = this.busy;
        form.appendChild(submit);
        this.submitEl = submit;
        this.host.appendChild(form);
        this.dropdown = form;
        requestAnimationFrame(() => {
            if (this.open && this.dropdown === form) username.focus();
        });
    }
}

customElements.define('eb-account-button', AccountButton);

declare global {
    interface HTMLElementTagNameMap {
        'eb-account-button': AccountButton;
    }
}
