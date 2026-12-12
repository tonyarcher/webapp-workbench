import { createShellRoot, renderShell } from './app-shell-render';
import { fediverseLanding, loadFediverse, submitFediverse } from './app-shell-fediverse';
import '../login-form/login-form';
import '../totp-form/totp-form';
import {
    API_VERSION_HEADERS,
    csrfUrl,
    isCsrfError,
    isHealthOk,
    healthzUrl,
    loginTotpUrl,
    loginUrl,
    logoutUrl,
    meUrl,
    readBackupCodes,
    readCsrf,
    readErr,
    passkeyLoginBeginUrl,
    passkeyLoginFinishUrl,
    passkeyRegisterBeginUrl,
    passkeyRegisterFinishUrl,
    readMe,
    readPasskeyBegin,
    readTotpBegin,
    registerUrl,
    totpBeginUrl,
    totpConfirmUrl,
    totpRequired,
} from '../../services/api';
import { returnPathFromSearch } from '../../services/return-path';

const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
import { credentialToJson, decodeCreateOptions, decodeRequestOptions } from '../../services/webauthn';

type View = 'loading' | 'form' | 'totp' | 'home' | 'enroll' | 'backups';

function captureInputs(container: HTMLElement | null): Array<{ formSelector: string; name: string; value: string }> {
    const values: Array<{ formSelector: string; name: string; value: string }> = [];
    if (!container) return values;
    for (const form of container.querySelectorAll('uw-login-form, uw-totp-form')) {
        const tag = form.tagName.toLowerCase();
        const root = form.shadowRoot;
        if (!root) continue;
        for (const input of root.querySelectorAll<HTMLInputElement>('input')) {
            values.push({ formSelector: tag, name: input.name, value: input.value });
        }
    }
    return values;
}

function restoreInputs(
    container: HTMLElement | null,
    values: Array<{ formSelector: string; name: string; value: string }>,
): void {
    if (!container) return;
    for (const { formSelector, name, value } of values) {
        const form = container.querySelector(formSelector);
        const input = form?.shadowRoot?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
        if (input) input.value = value;
    }
}

export class AppShell extends HTMLElement {
    apiStatus: 'unknown' | 'ok' | 'down' = 'unknown';
    view: View = 'loading';
    mode: 'login' | 'register' = 'login';
    error = '';
    busy = false;
    username = '';
    totpOn = false;
    passkeyCount = 0;
    enrollSecret = '';
    enrollOtpauth = '';
    backupCodes: string[] = [];

    abort: AbortController | null = null;
    csrf = '';
    returnTo: string | null = null;
    fediverseOn = false;

    root: ShadowRoot;

    constructor() {
        super();
        this.root = createShellRoot(this);
    }

    connectedCallback(): void {
        this.returnTo = returnPathFromSearch(location.search);
        this.abort = new AbortController();
        void this.boot(this.abort.signal).catch(() => {});
    }

    disconnectedCallback(): void {
        this.abort?.abort();
        this.abort = null;
    }

    render(): void {
        const container = this.root.querySelector('.container') as HTMLDivElement | null;
        const values = captureInputs(container);
        renderShell(this);
        restoreInputs(this.root.querySelector('.container') as HTMLDivElement | null, values);
    }

    private async boot(signal: AbortSignal): Promise<void> {
        await this.ping(signal);
        if (!this.isConnected) return;
        try {
            this.csrf = (await this.loadCsrf(signal)) ?? '';
            if (!this.isConnected) return;
            this.fediverseOn = await loadFediverse(signal);
            if (!this.isConnected) return;
            const me = await this.loadMe(signal);
            if (!this.isConnected) return;
            if (me) {
                this.signedIn(me.username, me.totpEnabled, me.passkeyCount);
                return;
            }
            this.afterSignOut();
        } catch {
            if (!this.isConnected) return;
            this.view = 'form';
        }
        this.render();
    }

    /**
     * Landing state after a sign-out, a fresh visit, or a fediverse callback.
     * The callback shape lives in `./app-shell-fediverse`; nothing from the
     * query is rendered.
     */
    private afterSignOut(): void {
        const landing = fediverseLanding(location.search);
        if (landing === null) {
            this.view = 'form';
            return;
        }
        if (landing.view === 'totp') {
            this.view = 'totp';
            this.error = '';
            return;
        }
        this.view = 'form';
        this.error = landing.error;
    }

    private signedIn(username: string, totpEnabled: boolean, passkeyCount = 0): void {
        this.username = username;
        this.totpOn = totpEnabled;
        this.passkeyCount = passkeyCount;
        this.view = 'home';
        this.render();
    }

    private async ping(signal: AbortSignal): Promise<void> {
        try {
            const response = await fetch(healthzUrl(), { signal, headers: { ...API_VERSION_HEADERS } });
            const body: unknown = await response.json();
            if (!this.isConnected) return;
            this.apiStatus = response.ok && isHealthOk(body) ? 'ok' : 'down';
        } catch {
            if (!this.isConnected) return;
            this.apiStatus = 'down';
        }
        this.render();
    }

    private async loadCsrf(signal: AbortSignal): Promise<string | null> {
        try {
            const response = await fetch(csrfUrl(), {
                signal,
                credentials: 'include',
                headers: { ...API_VERSION_HEADERS },
            });
            if (!response.ok) return null;
            const body: unknown = await response.json();
            return readCsrf(body);
        } catch {
            // Offline, an aborted fetch, or a proxy error page: no token.
            return null;
        }
    }

    private async loadMe(
        signal: AbortSignal,
    ): Promise<{ id: string; username: string; totpEnabled: boolean; passkeyCount: number } | null> {
        const response = await fetch(meUrl(), { signal, credentials: 'include', headers: { ...API_VERSION_HEADERS } });
        if (response.status === HTTP_UNAUTHORIZED) return null;
        const body: unknown = await response.json();
        return readMe(body);
    }

    onFediverse = (event: CustomEvent<{ host: string }>): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void submitFediverse(this, event.detail.host, signal).catch(() => {});
    };

    onMode = (event: CustomEvent<{ mode: 'login' | 'register' }>): void => {
        this.mode = event.detail.mode;
        this.error = '';
        this.render();
    };

    onSubmit = (event: CustomEvent<{ mode: 'login' | 'register'; username: string; password: string }>): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void this.submitPassword(event.detail, signal).catch(() => {});
    };

    failNetwork(): void {
        if (!this.isConnected) return;
        this.busy = false;
        this.error = 'network error';
        this.render();
    }

    private async submitPassword(
        detail: { mode: 'login' | 'register'; username: string; password: string },
        signal: AbortSignal,
    ): Promise<void> {
        this.busy = true;
        this.error = '';
        this.render();
        try {
            const url = detail.mode === 'register' ? registerUrl() : loginUrl();
            const result = await this.postJson(url, { username: detail.username, password: detail.password }, signal);
            if (!this.isConnected) return;
            this.busy = false;
            this.applyAuthResult(detail.username, result);
        } catch {
            this.failNetwork();
        }
        this.render();
    }

    private applyAuthResult(username: string, result: { ok: boolean; body: unknown }): void {
        if (!result.ok) {
            this.error = readErr(result.body);
            this.render();
            return;
        }
        if (totpRequired(result.body)) {
            this.view = 'totp';
            this.error = '';
            this.render();
            return;
        }
        if (this.returnTo) {
            location.assign(this.returnTo);
            return;
        }
        const me = readMe(result.body);
        this.signedIn(me?.username ?? username, me?.totpEnabled ?? false, me?.passkeyCount ?? 0);
    }

    onTotpLogin = (event: CustomEvent<{ code: string }>): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void this.submitTotpLogin(event.detail.code, signal).catch(() => {});
    };

    private async submitTotpLogin(code: string, signal: AbortSignal): Promise<void> {
        this.busy = true;
        this.error = '';
        this.render();
        try {
            const result = await this.postJson(loginTotpUrl(), { code }, signal);
            if (!this.isConnected) return;
            this.busy = false;
            this.applyAuthResult(this.username, result);
        } catch {
            this.failNetwork();
        }
        this.render();
    }

    onEnroll = (): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void this.beginEnroll(signal).catch(() => {});
    };

    private async beginEnroll(signal: AbortSignal): Promise<void> {
        this.error = '';
        this.render();
        try {
            const result = await this.postJson(totpBeginUrl(), {}, signal);
            if (!this.isConnected) return;
            if (!result.ok) {
                this.error = readErr(result.body);
                this.render();
                return;
            }
            const begin = readTotpBegin(result.body);
            if (!begin) {
                this.error = 'could not start authenticator setup';
                this.render();
                return;
            }
            this.enrollSecret = begin.secret;
            this.enrollOtpauth = begin.otpauth;
            this.view = 'enroll';
        } catch {
            this.failNetwork();
        }
        this.render();
    }

    onTotpConfirm = (event: CustomEvent<{ code: string }>): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void this.confirmEnroll(event.detail.code, signal).catch(() => {});
    };

    private async confirmEnroll(code: string, signal: AbortSignal): Promise<void> {
        this.busy = true;
        this.error = '';
        this.render();
        try {
            const result = await this.postJson(totpConfirmUrl(), { code }, signal);
            if (!this.isConnected) return;
            this.busy = false;
            if (!result.ok) {
                this.error = readErr(result.body);
                this.render();
                return;
            }
            this.backupCodes = readBackupCodes(result.body) ?? [];
            this.totpOn = true;
            this.view = 'backups';
        } catch {
            this.failNetwork();
        }
        this.render();
    }

    onLogout = (): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void this.logout(signal).catch(() => {});
    };

    private async logout(signal: AbortSignal): Promise<void> {
        const result = await this.postJson(logoutUrl(), undefined, signal);
        if (!this.isConnected) return;
        if (!result.ok) {
            this.error = 'sign out failed';
            this.render();
            return;
        }
        this.username = '';
        this.totpOn = false;
        this.passkeyCount = 0;
        this.view = 'form';
        // Render the signed-out view regardless of whether CSRF refresh succeeds.
        this.render();
        // Refresh is non-fatal: a failure keeps the current token and the next
        // POST retries after fetching a fresh pair.
        this.csrf = (await this.loadCsrf(signal)) ?? this.csrf;
    }

    onAddPasskey = (): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void this.addPasskey(signal).catch(() => {});
    };

    onPasskeyLogin = (): void => {
        const signal = this.abort?.signal;
        if (!signal) return;
        void this.passkeyLogin(signal).catch(() => {});
    };

    private async addPasskey(signal: AbortSignal): Promise<void> {
        this.error = '';
        this.busy = true;
        this.render();
        try {
            const begin = await this.postJson(passkeyRegisterBeginUrl(), {}, signal);
            if (!this.isConnected) return;
            if (!begin.ok) {
                this.busy = false;
                this.error = readErr(begin.body);
                this.render();
                return;
            }
            await this.finishPasskeyCreate(begin.body, signal);
        } catch {
            this.failNetwork();
        }
        this.render();
    }

    private async finishPasskeyCreate(body: unknown, signal: AbortSignal): Promise<void> {
        const parsed = readPasskeyBegin(body);
        const cred = await this.createPasskey(parsed);
        if (!cred || !parsed) return;
        await this.sendPasskeyCreate(parsed.requestId, cred, signal);
    }

    private async createPasskey(
        parsed: { options: unknown; requestId: string } | null,
    ): Promise<PublicKeyCredential | null> {
        if (!parsed || !navigator.credentials) {
            this.busy = false;
            this.error = 'passkeys are not available';
            this.render();
            return null;
        }
        const cred = await navigator.credentials.create(decodeCreateOptions(parsed.options));
        if (cred instanceof PublicKeyCredential) return cred;
        this.busy = false;
        this.error = 'passkey not created';
        this.render();
        return null;
    }

    private async sendPasskeyCreate(requestId: string, cred: PublicKeyCredential, signal: AbortSignal): Promise<void> {
        const finish = await this.postJson(
            passkeyRegisterFinishUrl(),
            { requestId, credential: credentialToJson(cred) },
            signal,
        );
        if (!this.isConnected) return;
        this.busy = false;
        if (!finish.ok) {
            this.error = readErr(finish.body);
            this.render();
            return;
        }
        this.passkeyCount += 1;
        this.render();
    }

    private async passkeyLogin(signal: AbortSignal): Promise<void> {
        this.error = '';
        this.busy = true;
        this.render();
        try {
            const begin = await this.postJson(passkeyLoginBeginUrl(), {}, signal);
            if (!this.isConnected) return;
            if (!begin.ok) {
                this.busy = false;
                this.error = readErr(begin.body);
                this.render();
                return;
            }
            await this.finishPasskeyGet(begin.body, signal);
        } catch {
            this.failNetwork();
        }
        this.render();
    }

    private async finishPasskeyGet(body: unknown, signal: AbortSignal): Promise<void> {
        const parsed = readPasskeyBegin(body);
        if (!parsed || !navigator.credentials) {
            this.busy = false;
            this.error = 'passkeys are not available';
            this.render();
            return;
        }
        const cred = await navigator.credentials.get(decodeRequestOptions(parsed.options));
        if (!(cred instanceof PublicKeyCredential)) {
            this.busy = false;
            this.error = 'passkey not used';
            this.render();
            return;
        }
        const finish = await this.postJson(
            passkeyLoginFinishUrl(),
            { requestId: parsed.requestId, credential: credentialToJson(cred) },
            signal,
        );
        if (!this.isConnected) return;
        this.busy = false;
        this.applyAuthResult(this.username, finish);
    }

    /**
     * POST with the CSRF pair, retrying once after a fresh token. Public so
     * the fediverse control (`app-shell-fediverse`) can sign through it.
     *
     * `wb_csrf` expires after 12h, but a tab left open keeps the token it read
     * at boot. The next POST then sends a header with no cookie and the API
     * answers 403 before any handler runs. Re-fetching /csrf re-issues the
     * cookie, so the retry matches; the rejected request changed nothing, which
     * is what makes the retry safe. `payload` is undefined for a bodyless POST.
     */
    async postJson(url: string, payload: unknown, signal: AbortSignal): Promise<{ ok: boolean; body: unknown }> {
        const first = await this.postOnce(url, payload, signal);
        const firstBody: unknown = await first.json().catch(() => null);
        if (first.status !== HTTP_FORBIDDEN || !isCsrfError(firstBody)) return { ok: first.ok, body: firstBody };
        const token = await this.loadCsrf(signal);
        if (!token || !this.isConnected) return { ok: first.ok, body: firstBody };
        this.csrf = token;
        const retry = await this.postOnce(url, payload, signal);
        return { ok: retry.ok, body: await retry.json().catch(() => null) };
    }

    private postOnce(url: string, payload: unknown, signal: AbortSignal): Promise<Response> {
        const headers: Record<string, string> = { ...API_VERSION_HEADERS, 'X-CSRF-Token': this.csrf };
        const init: RequestInit = { method: 'POST', signal, credentials: 'include', headers };
        if (payload !== undefined) {
            headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(payload);
        }
        return fetch(url, init);
    }

    onBrandClick = (): void => {
        if (this.view === 'loading') return;
        if (this.view === 'home') return;
        const signal = new AbortController().signal;
        void this.loadMe(signal)
            .then((me) => {
                if (!this.isConnected) return;
                if (me) this.signedIn(me.username, me.totpEnabled, me.passkeyCount);
                else this.view = 'form';
                this.render();
            })
            .catch(() => {
                if (!this.isConnected) return;
                this.view = 'form';
                this.render();
            });
    };

    apiLabel(): string {
        if (this.apiStatus === 'ok') return 'ok';
        if (this.apiStatus === 'down') return 'down';
        return 'checking';
    }
}

customElements.define('uw-app-shell', AppShell);

declare global {
    interface HTMLElementTagNameMap {
        'uw-app-shell': AppShell;
    }
}
