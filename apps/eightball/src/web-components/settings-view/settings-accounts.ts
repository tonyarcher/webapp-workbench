// Settings > Accounts: one list of every connected fediverse account,
// with per-account sign-in, sign-out, active-instance switch, and Sloup inclusion.
import { activateServer, connectAccount, removeServer } from '../../mutations';
import { authSessionsQuery, QueryController, serversQuery, settingsQuery } from '../../query/query';
import type { ServerRecord } from '../../types';
import { append, element as make, VanillaElement } from '../vanilla-element';
import '../account-button/account-button';
import { softwareDisplayName } from '../../services/canonical/capabilities';
import { toggleWireSource } from '../../mutations';
import styles from './settings-accounts.css?inline';

interface StoredSession {
    host: string;
    username: string;
}

export class SettingsAccounts extends VanillaElement {
    static override styles = { cssText: styles };

    private readonly serversController = new QueryController(this, () => serversQuery());
    private readonly sessionsController = new QueryController(this, () => authSessionsQuery());
    private readonly settingsController = new QueryController(this, () => settingsQuery());
    private rendered = false;
    private listEl!: HTMLDivElement;
    private formEl!: HTMLFormElement;
    private inputEl!: HTMLInputElement;
    private errorEl!: HTMLParagraphElement;
    private input = '';
    private error = '';
    private busy = false;

    private readonly onSubmit = (event: Event): void => {
        event.preventDefault();
        if (this.busy) return;
        const host = this.input.trim();
        if (!host) return;
        this.busy = true;
        this.error = '';
        this.requestUpdate('connect', null);
        void connectAccount(host)
            .then(() => {
                this.input = '';
                this.inputEl.value = '';
            })
            .catch((e: unknown) => {
                this.error = e instanceof Error ? e.message : String(e);
            })
            .finally(() => {
                this.busy = false;
                this.requestUpdate('connect', null);
            });
    };

    private buildConnectForm(): void {
        this.formEl = make('form', 'accounts-form');
        this.formEl.addEventListener('submit', this.onSubmit);
        const label = make('label', 'accounts-label', 'Add a Mastodon, Lemmy, or PieFed account');
        label.setAttribute('for', 'accounts-host-input');
        this.inputEl = make('input', 'accounts-input');
        this.inputEl.id = 'accounts-host-input';
        this.inputEl.type = 'text';
        this.inputEl.placeholder = 'mastodon.social or lemmy.world';
        this.inputEl.addEventListener('input', () => {
            this.input = this.inputEl.value;
            this.error = '';
            this.syncConnectForm();
        });
        const submit = make('button', 'accounts-button', 'Add account');
        submit.type = 'submit';
        append(this.formEl, label, this.inputEl, submit, make('p', 'accounts-error', ''));
        this.formEl.appendChild(
            make(
                'p',
                'accounts-hint',
                'Add at least two servers here, then tap Log in on each row. Mastodon opens the instance sign-in page; Lemmy and PieFed use a username and password that is never stored. Added servers join the Sloup stream automatically.',
            ),
        );
    }

    private syncConnectForm(): void {
        const submit = this.formEl.querySelector<HTMLButtonElement>('button[type="submit"]');
        if (submit) {
            submit.textContent = this.busy ? 'Connecting…' : 'Add account';
            submit.disabled = this.busy || !this.input.trim();
        }
        if (this.inputEl.value !== this.input && document.activeElement !== this.inputEl) {
            this.inputEl.value = this.input;
        }
        this.errorEl.textContent = this.error;
        this.errorEl.hidden = !this.error;
    }

    private renderRow(
        server: ServerRecord,
        session: StoredSession | undefined,
        active: boolean,
        inWire: boolean,
    ): HTMLElement {
        const row = make('div', 'accounts-row');
        const info = make('div', 'accounts-info');
        const label = softwareDisplayName(server.software, server.capabilities);
        append(
            info,
            make('span', 'accounts-host', server.name || server.host),
            make('span', 'accounts-detail', `${server.host} · ${label}${session ? ` · @${session.username}` : ''}`),
        );
        row.appendChild(info);
        const actions = make('div', 'accounts-actions');
        const wireBtn = make(
            'button',
            'accounts-button' + (inWire ? ' active' : ''),
            inWire ? 'In Sloup' : 'Add to Sloup',
        );
        wireBtn.type = 'button';
        wireBtn.setAttribute('aria-pressed', String(inWire));
        wireBtn.addEventListener('click', () => {
            void toggleWireSource(server.host).catch((error) => console.error('toggleWireSource failed', error));
        });
        actions.appendChild(wireBtn);
        if (!active) {
            const makeActive = make('button', 'accounts-button', 'Make active');
            makeActive.type = 'button';
            makeActive.addEventListener('click', () => activateServer(server));
            actions.appendChild(makeActive);
        } else {
            actions.appendChild(make('span', 'accounts-active', 'Active'));
        }
        const account = document.createElement('eb-account-button') as unknown as HTMLElement & Record<string, unknown>;
        account['instance'] = server.host;
        account['software'] = server.software;
        actions.appendChild(account);
        const remove = make('button', 'accounts-button danger', 'Remove');
        remove.type = 'button';
        remove.title = 'Remove server and its saved login';
        remove.addEventListener('click', () => {
            void removeServer(server.host).catch((error) => console.error('removeServer failed', error));
        });
        actions.appendChild(remove);
        row.appendChild(actions);
        return row;
    }

    override render(): void {
        if (!this.rendered) {
            this.buildConnectForm();
            this.errorEl = this.formEl.querySelector('.accounts-error') as HTMLParagraphElement;
            this.listEl = make('div', 'accounts-list');
            this.setContent(this.formEl, this.listEl);
            this.rendered = true;
        }
        this.syncConnectForm();
        const servers = this.serversController.value.data ?? [];
        const sessions = this.sessionsController.value.data ?? [];
        const settings = this.settingsController.value.data;
        const byHost = new Map<string, StoredSession>(
            sessions.map((session: StoredSession) => [session.host, session]),
        );
        const selected = settings?.wireSources ?? (settings?.instance ? [settings.instance] : []);
        this.listEl.replaceChildren(
            ...servers.map((server: ServerRecord) =>
                this.renderRow(
                    server,
                    byHost.get(server.host),
                    server.host === settings?.instance,
                    selected.includes(server.host),
                ),
            ),
        );
        if (servers.length === 0) {
            this.listEl.appendChild(make('p', 'accounts-empty', 'No accounts yet. Add one above.'));
        }
    }
}
customElements.define('eb-settings-accounts', SettingsAccounts);
declare global {
    interface HTMLElementTagNameMap {
        'eb-settings-accounts': SettingsAccounts;
    }
}
