// Settings > Accounts: one list of every connected fediverse account,
// with per-account sign-in, sign-out, active-instance switch, and Sloup inclusion.
import { activateServer, removeServer } from '../../mutations';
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
            this.listEl = make('div', 'accounts-list');
            this.setContent(this.listEl);
            this.rendered = true;
        }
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
            this.listEl.appendChild(make('p', 'accounts-empty', 'No servers yet. Add one under Servers above.'));
        }
    }
}
customElements.define('eb-settings-accounts', SettingsAccounts);
declare global {
    interface HTMLElementTagNameMap {
        'eb-settings-accounts': SettingsAccounts;
    }
}
