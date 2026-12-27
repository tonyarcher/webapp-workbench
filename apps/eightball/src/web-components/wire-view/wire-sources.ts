// Sloup source picker: pick which connected servers feed the unified stream.
// Sign in to accounts under Settings > Accounts.
import { toggleWireSource } from '../../mutations';
import { authSessionsQuery, QueryController, serversQuery } from '../../query/query';
import type { ServerRecord } from '../../types';
import { append, element as make, VanillaElement } from '../vanilla-element';
import { softwareDisplayName } from '../../services/canonical/capabilities';
import styles from './wire-sources.css?inline';

interface StoredSession {
    host: string;
    username: string;
}

export class WireSources extends VanillaElement {
    static override styles = { cssText: styles };

    private readonly serversController = new QueryController(this, () => serversQuery());
    private readonly sessionsController = new QueryController(this, () => authSessionsQuery());
    private selected: string[] = [];
    private rendered = false;
    private listEl!: HTMLDivElement;

    set sources(next: string[]) {
        const key = next.join('|');
        if (key === this.selected.join('|')) return;
        this.selected = [...next];
        this.requestUpdate('sources', null);
    }

    private renderRow(server: ServerRecord, session: StoredSession | undefined): HTMLElement {
        const active = this.selected.includes(server.host);
        const button = make('button', 'wire-source-option' + (active ? ' active' : ''));
        button.type = 'button';
        button.setAttribute('aria-pressed', String(active));
        const label = softwareDisplayName(server.software, server.capabilities);
        const title = make('span', 'wire-source-name', server.name || server.host);
        const detail = make(
            'span',
            'wire-source-host',
            `${server.host} · ${label}${session ? ` · @${session.username}` : ' · not signed in'}`,
        );
        append(button, title, detail);
        if (active) button.appendChild(make('span', 'wire-source-check', '✓'));
        button.addEventListener('click', () => {
            void toggleWireSource(server.host).catch((error) => console.error('toggleWireSource failed', error));
        });
        return button;
    }

    override render(): void {
        if (!this.rendered) {
            this.listEl = make('div', 'wire-source-list');
            this.setContent(this.listEl);
            this.rendered = true;
        }
        const servers = this.serversController.value.data ?? [];
        const sessions = this.sessionsController.value.data ?? [];
        const byHost = new Map<string, StoredSession>(
            sessions.map((session: StoredSession) => [session.host, session]),
        );
        this.listEl.replaceChildren(
            make('p', 'wire-source-hint', 'Select the servers to blend into Sloup. Sign in under Settings > Accounts.'),
            ...servers.map((server: ServerRecord) => this.renderRow(server, byHost.get(server.host))),
        );
        if (servers.length === 0) {
            this.listEl.appendChild(make('p', 'wire-source-empty', 'No servers connected yet. Add one in Settings.'));
        }
    }
}
customElements.define('eb-wire-sources', WireSources);
declare global {
    interface HTMLElementTagNameMap {
        'eb-wire-sources': WireSources;
    }
}
