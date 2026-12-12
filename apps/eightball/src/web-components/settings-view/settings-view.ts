import { VanillaElement, append, element as make } from '../vanilla-element';
import {
    activateServer,
    clearCaches,
    companionSyncState,
    rememberServer,
    removeServer,
    setInstance,
} from '../../mutations';
import { popularServersQuery, QueryController, serversQuery } from '../../query/query';
import { normalizeInstanceUrl } from '../../services/lemmy';
import { softwareDisplayName } from '../../services/canonical/capabilities';
import { probeInstanceSite } from '../../services/probe';
import type { InstanceCapabilities, LemmySite, PopularServer, ServerRecord, Settings, Software } from '../../types';
import styles from './settings-view.css?inline';

export class SettingsView extends VanillaElement {
    static override styles = { cssText: styles };

    private _settings!: Settings;
    private _site: LemmySite | null = null;
    private _software: Software = 'unknown';

    private readonly serversController = new QueryController<ServerRecord[]>(this, () => serversQuery());
    private readonly popularController = new QueryController<PopularServer[]>(this, () => popularServersQuery());

    private input = '';
    private error = '';
    private warning = '';
    private saved = false;
    private validating = false;
    private clearing = false;
    private busyHost: string | null = null;

    private rendered = false;
    private instanceInput!: HTMLInputElement;
    private saveButton!: HTMLButtonElement;
    private messages!: HTMLDivElement;
    private serverList!: HTMLDivElement;
    private popularHost!: HTMLDivElement;
    private connectedHint!: HTMLParagraphElement;
    private syncHint: HTMLParagraphElement | null = null;
    private clearButton!: HTMLButtonElement;

    get settings(): Settings {
        return this._settings;
    }
    set settings(next: Settings) {
        if (this._settings === next) return;
        const old = this._settings;
        this._settings = next;
        if (!this.input) this.input = next?.instance ?? '';
        this.requestUpdate('settings', old);
    }
    get site(): LemmySite | null {
        return this._site;
    }
    set site(next: LemmySite | null) {
        if (this._site === next) return;
        const old = this._site;
        this._site = next;
        this.requestUpdate('site', old);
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

    private readonly onInput = (event: Event): void => {
        this.input = (event.target as HTMLInputElement).value;
        this.error = '';
        this.warning = '';
        this.saved = false;
        this.requestUpdate('form', null);
    };

    private beginValidation(): void {
        this.validating = true;
        this.error = '';
        this.warning = '';
        this.saved = false;
        this.requestUpdate('form', null);
    }

    private async onSave(): Promise<void> {
        const host = normalizeInstanceUrl(this.input);
        if (!host) {
            this.error = 'That does not look like a valid instance URL (try lemmy.world).';
            this.requestUpdate('form', null);
            return;
        }
        this.beginValidation();
        try {
            const { site, software, capabilities } = await probeInstanceSite(host);
            this.warnForSoftware(host, software, capabilities);
            await this.persistSite(host, site, software, capabilities);
        } catch (e) {
            this.error = e instanceof Error ? e.message : String(e);
        } finally {
            this.validating = false;
        }
        this.requestUpdate('form', null);
    }

    private warnForSoftware(host: string, software: Software, capabilities?: InstanceCapabilities): void {
        const name = softwareDisplayName(software, capabilities);
        if (software === 'mastodon') {
            this.warning = `${host} runs ${name} — sign in with the Mastodon button in the top bar; no password is needed.`;
        } else if (software === 'piefed') this.warning = `${host} runs ${name} — feeds will use PieFed's own API.`;
        else if (software === 'unknown') {
            this.warning =
                `${host} responds, but reports no compatible API version. ` +
                `Feeds may not load unless it supports the Lemmy or PieFed API.`;
        }
    }

    private async persistSite(
        host: string,
        site: LemmySite,
        software: Software,
        capabilities: InstanceCapabilities,
    ): Promise<void> {
        this.site = site;
        await rememberServer(host, site.name || host, software, capabilities);
        setInstance(host);
        this.saved = true;
    }

    private readonly onPopularTap = async (server: PopularServer): Promise<void> => {
        this.busyHost = server.host;
        this.error = '';
        this.warning = '';
        this.saved = false;
        this.requestUpdate('form', null);
        try {
            const { site, software, capabilities } = await probeInstanceSite(server.host);
            this.site = site;
            await rememberServer(server.host, site.name || server.name, software, capabilities);
            setInstance(server.host);
            this.saved = true;
        } catch (e) {
            this.error = `${server.name}: ${e instanceof Error ? e.message : String(e)}`;
        } finally {
            this.busyHost = null;
        }
        this.requestUpdate('form', null);
    };

    private readonly onClearCache = async (): Promise<void> => {
        this.clearing = true;
        this.requestUpdate('form', null);
        await clearCaches();
        this.clearing = false;
        this.requestUpdate('form', null);
    };

    private softwareLabel(): string | null {
        if (this._software === 'unknown') {
            const active = this.serversController.value.data?.find(
                (server) => server.host === this._settings?.instance,
            );
            return active?.capabilities ? softwareDisplayName(active.software, active.capabilities) : null;
        }
        return softwareDisplayName(this._software);
    }

    private renderServerRow(server: ServerRecord): HTMLElement {
        const active = server.host === this._settings.instance;
        const baseLabel = softwareDisplayName(server.software, server.capabilities);
        const versionSuffix = server.capabilities?.softwareVersion ? ` ${server.capabilities.softwareVersion}` : '';
        const softwareLabel = `${baseLabel}${versionSuffix}`;
        const row = make('div', `server-row${active ? ' active' : ''}`);
        const main = make('span', 'server-main');
        append(
            main,
            make('span', 'server-name', server.name),
            make('span', 'server-host', `${server.host} · ${softwareLabel}`),
        );
        row.appendChild(main);
        if (active) {
            row.appendChild(make('span', 'active-mark', 'Active'));
        } else {
            const activate = make('button', 'row-button', 'Make active');
            activate.addEventListener('click', () => activateServer(server));
            row.appendChild(activate);
        }
        const remove = make('button', 'row-button danger', 'Remove');
        remove.title = 'Remove server and its saved login';
        remove.addEventListener('click', () => {
            void removeServer(server.host).catch((error) => console.error('removeServer failed', error));
        });
        row.appendChild(remove);
        return row;
    }

    private syncPopular(servers: PopularServer[]): void {
        this.popularHost.replaceChildren();
        if (servers.length === 0) {
            this.popularHost.appendChild(make('p', 'section-hint', 'The popular list is unavailable right now.'));
            return;
        }
        const grid = make('div', 'popular-grid');
        for (const server of servers) {
            const card = make('button', 'popular-card');
            card.disabled = this.busyHost !== null;
            card.addEventListener('click', () => void this.onPopularTap(server));
            const main = make('span', 'popular-main');
            append(main, make('span', 'popular-name', server.name), make('span', 'popular-host', server.host));
            card.appendChild(main);
            if (server.nsfw) card.appendChild(make('span', 'nsfw-badge', 'NSFW'));
            if (this.busyHost === server.host) card.appendChild(make('span', 'busy-dot'));
            grid.appendChild(card);
        }
        this.popularHost.appendChild(grid);
    }

    private section(title: string, hint: string): HTMLElement {
        const section = make('section', 'section');
        append(section, make('h2', 'section-title', title), make('p', 'section-hint', hint));
        return section;
    }

    private build(): void {
        const page = make('div', 'settings-page');
        append(page, make('h1', 'page-title', 'Settings'));

        const servers = this.section(
            'Servers',
            'Add any Lemmy or PieFed server — it is validated before connecting. Saved servers and their logins live in this browser only; one server is active at a time.',
        );
        const formRow = make('div', 'form-row');
        this.instanceInput = make('input', 'instance-input');
        this.instanceInput.type = 'text';
        this.instanceInput.placeholder = 'lemmy.world';
        this.instanceInput.value = this.input;
        this.instanceInput.addEventListener('input', this.onInput);
        this.instanceInput.addEventListener('keydown', (event) => {
            if ((event as KeyboardEvent).key === 'Enter') void this.onSave();
        });
        this.saveButton = make('button', 'save-button', 'Add server');
        this.saveButton.addEventListener('click', () => void this.onSave());
        append(formRow, this.instanceInput, this.saveButton);
        this.messages = make('div', 'messages');
        this.connectedHint = make('p', 'section-hint');
        this.serverList = make('div', 'server-list');
        append(servers, formRow, this.messages, this.connectedHint, this.serverList);

        const popular = this.section(
            'Popular servers',
            'A curated list, plus the current top Lemmy instances from the public registry. Tap one to connect.',
        );
        this.popularHost = make('div', 'popular-host');
        popular.appendChild(this.popularHost);

        const storage = this.section(
            'Storage',
            'Cached posts and communities are kept for 10 minutes and reused on load.',
        );
        this.clearButton = make('button', 'save-button', 'Clear cached data');
        this.clearButton.addEventListener('click', () => void this.onClearCache());
        storage.appendChild(this.clearButton);

        const account = this.section(
            'Account',
            'Use the Log in button in the top bar to unlock Subscribed, Suggested, and Moderator feeds. Lemmy and PieFed sign in with a password that is never stored; Mastodon signs in on the instance itself and Eightball keeps only the session token it issues. Each server keeps its own session; you are logged into one at a time.',
        );

        this.syncHint = account.querySelector('.section-hint');
        append(page, servers, popular, storage, account);
        this.renderRoot.appendChild(page);
        this.rendered = true;
    }

    override render(): void {
        if (!this.rendered) this.build();
        if (this.syncHint) {
            const syncState = companionSyncState();
            this.syncHint.textContent =
                syncState === 'on'
                    ? 'Settings sync is on for this Eightball account (companion API). Per-instance logins stay in this browser only.'
                    : syncState === 'signed-out'
                      ? 'Sign in to Eightball in the top bar to sync these settings across devices. Until then they live on this device only.'
                      : 'No companion API reachable — these settings stay on this device (local only). Sign-in to instances works either way.';
        }
        if (this.renderRoot.activeElement !== this.instanceInput && this.instanceInput.value !== this.input) {
            this.instanceInput.value = this.input;
        }
        this.saveButton.textContent = this.validating ? 'Checking…' : 'Add server';
        this.saveButton.disabled = this.validating;
        this.clearButton.textContent = this.clearing ? 'Clearing…' : 'Clear cached data';
        this.clearButton.disabled = this.clearing;

        this.messages.replaceChildren();
        if (this.error) this.messages.appendChild(make('p', 'form-error', this.error));
        if (this.warning) this.messages.appendChild(make('p', 'form-warning', this.warning));
        if (this.saved) this.messages.appendChild(make('p', 'form-ok', 'Connected. Feeds will reload.'));

        const siteName = this._site?.name ?? this._settings.instance;
        const servers = this.serversController.value.data ?? [];
        const activeServer = servers.find((server) => server.host === this._settings.instance);
        const label = this.softwareLabel();
        const version = this._site?.version ?? activeServer?.capabilities?.softwareVersion;
        this.connectedHint.replaceChildren(document.createTextNode('Connected to '));
        const strong = make('strong', null, siteName);
        this.connectedHint.appendChild(strong);
        if (label && version) this.connectedHint.appendChild(document.createTextNode(` · ${label} ${version}`));

        this.serverList.replaceChildren(...servers.map((server) => this.renderServerRow(server)));
        this.syncPopular(this.popularController.value.data ?? []);
    }
}

customElements.define('eb-settings-view', SettingsView);

declare global {
    interface HTMLElementTagNameMap {
        'eb-settings-view': SettingsView;
    }
}
