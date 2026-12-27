// Sloup source picker: choose which connected servers feed the unified
// stream. Reads servers + saved sessions, and persists the ordered host list
// through setWireSources. One tap toggles a source; changes refresh Sloup.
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

    private renderRow(server: ServerRecord, loggedIn: boolean): HTMLElement {
        const active = this.selected.includes(server.host);
        const button = make('button', 'wire-source-option' + (active ? ' active' : ''));
        button.type = 'button';
        button.setAttribute('aria-pressed', String(active));
        const label = softwareDisplayName(server.software, server.capabilities);
        const title = make('span', 'wire-source-name', server.name || server.host);
        const detail = make('span', 'wire-source-host', `${server.host} · ${label}${loggedIn ? ' · signed in' : ''}`);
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
        const signedIn = new Set(sessions.map((session: StoredSession) => session.host));
        const list = servers.length > 0 ? servers : [];
        this.listEl.replaceChildren(
            make(
                'p',
                'wire-source-hint',
                'Choose the servers to blend into Sloup. Saved servers with a login bring their home feed.',
            ),
            ...list.map((server: ServerRecord) => this.renderRow(server, signedIn.has(server.host))),
        );
        if (list.length === 0) {
            this.listEl.appendChild(
                make(
                    'p',
                    'wire-source-empty',
                    'No servers saved yet. Add a Lemmy, PieFed, or Mastodon server in Settings.',
                ),
            );
        }
    }
}
customElements.define('eb-wire-sources', WireSources);
declare global {
    interface HTMLElementTagNameMap {
        'eb-wire-sources': WireSources;
    }
}
