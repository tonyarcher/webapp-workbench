import {
    activateServer,
    clearCaches,
    companionSyncState,
    rememberServer,
    removeServer,
    setInstance,
    setTheme,
    setWireWeights,
} from '../../mutations';
import { popularServersQuery, QueryController, serversQuery } from '../../query/query';
import { softwareDisplayName } from '../../services/canonical/capabilities';
import { WIRE_PRESETS, wirePresetName } from '../../services/canonical/wire';
import { normalizeInstanceUrl } from '../../services/lemmy';
import { probeInstanceSite } from '../../services/probe';
import { resolveWireWeights } from '../../services/workbench/companion';
import type {
    InstanceCapabilities,
    LemmySite,
    PopularServer,
    ServerRecord,
    Settings,
    Software,
    ThemeSetting,
    WireWeights,
} from '../../types';
import { append, element as make, VanillaElement } from '../vanilla-element';
import '../account-button/account-button';
import './settings-accounts';
import { ACCENTS, applyAccent, getAccent } from '../../services/theme/accent';
import { resolveTheme } from '../../services/theme/theme';
import '../theme-stories/theme-stories';
import styles from './settings-view.css?inline';

const PERCENT_MAX = 100;
const HAND_MIN_CARDS = 5;
const HAND_MAX_CARDS = 9;

type SettingsTab = 'accounts' | 'servers' | 'sloup' | 'appearance' | 'storage';
const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
    { id: 'accounts', label: 'Accounts' },
    { id: 'servers', label: 'Servers' },
    { id: 'sloup', label: 'Sloup' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'storage', label: 'Storage' },
];

export class SettingsView extends VanillaElement {
    static override styles = { cssText: styles };

    private _settings!: Settings;
    private _site: LemmySite | null = null;
    private _software: Software = 'unknown';

    private readonly serversController = new QueryController(this, () => serversQuery());
    private readonly popularController = new QueryController(this, () => popularServersQuery());

    private input = '';
    private error = '';
    private warning = '';
    private saved = false;
    private validating = false;
    private clearing = false;
    private busyHost: string | null = null;

    private rendered = false;
    private tab: SettingsTab = 'accounts';
    private tabBar!: HTMLDivElement;
    private tabPanels = new Map<SettingsTab, HTMLElement>();
    private instanceInput!: HTMLInputElement;
    private saveButton!: HTMLButtonElement;
    private messages!: HTMLDivElement;
    private serverList!: HTMLDivElement;
    private popularHost!: HTMLDivElement;
    private connectedHint!: HTMLParagraphElement;
    private syncHint: HTMLParagraphElement | null = null;
    private themeSelect: HTMLSelectElement | null = null;
    private accentRow: HTMLDivElement | null = null;
    private gallery: (HTMLElement & { markActive: () => void }) | null = null;
    private presetLabelEl: HTMLSpanElement | null = null;
    private readonly wireSliders = new Map<keyof WireWeights, HTMLInputElement>();
    private readonly wireValues = new Map<keyof WireWeights, HTMLSpanElement>();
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

    /** Applies a full weights set (preset tap): persists and moves every slider. */
    private applyWireWeights(weights: WireWeights, presetLabel: HTMLSpanElement): void {
        this._settings = { ...this._settings, wireWeights: weights };
        setWireWeights(weights);
        presetLabel.textContent = wirePresetName(weights);
        for (const [key, input] of this.wireSliders) {
            input.value = String(weights[key]);
            const value = this.wireValues.get(key);
            if (value) value.textContent = String(weights[key]);
        }
    }

    private softwareLabel(): string | null {
        if (this._software === 'unknown') {
            const active = this.serversController.value.data?.find(
                (server: any) => server.host === this._settings?.instance,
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
            'Accounts',
            'Sign in to any saved server here. Lemmy and PieFed use a password that is never stored; Mastodon signs in on the instance itself and Eightball keeps only the session token it issues. Add a server to Sloup to include it in the combined feed.',
        );
        account.appendChild(document.createElement('eb-settings-accounts'));

        const wire = this.section(
            'Sloup',
            'Weights steer the dealer: what leads a hand, how story-like the order reads, and how wild the pull gets. Times Up stories arrive via Silo and ride the Times Up value slider.',
        );
        const wireWeights = resolveWireWeights(this._settings.wireWeights);
        const presetRow = make('div', 'wire-presets');
        const presetLabel = make('span', 'wire-preset-name', wirePresetName(wireWeights));
        this.presetLabelEl = presetLabel;
        for (const preset of WIRE_PRESETS) {
            const button = make('button', 'row-button', preset.name);
            button.type = 'button';
            button.addEventListener('click', () => {
                this.applyWireWeights({ ...preset.weights }, presetLabel);
            });
            presetRow.appendChild(button);
        }
        wire.appendChild(presetRow);
        const sliderDefs: { key: keyof WireWeights; label: string; min: number; max: number }[] = [
            { key: 'timesUp', label: 'Times Up value', min: 0, max: PERCENT_MAX },
            { key: 'hotness', label: 'Hotness', min: 0, max: PERCENT_MAX },
            { key: 'recency', label: 'Recency', min: 0, max: PERCENT_MAX },
            { key: 'storyFlow', label: 'Story flow', min: 0, max: PERCENT_MAX },
            { key: 'chaos', label: 'Chaos', min: 0, max: PERCENT_MAX },
            { key: 'handSize', label: 'Cards per pull', min: HAND_MIN_CARDS, max: HAND_MAX_CARDS },
        ];
        for (const def of sliderDefs) {
            const row = make('div', 'wire-slider-row');
            const label = make('label', 'wire-slider-label', def.label);
            const input = make('input', 'wire-slider');
            input.id = 'wire-slider-' + def.key;
            label.htmlFor = input.id;
            input.type = 'range';
            input.min = String(def.min);
            input.max = String(def.max);
            input.value = String(wireWeights[def.key]);
            input.setAttribute('aria-label', def.label);
            const value = make('span', 'wire-slider-value', String(wireWeights[def.key]));
            input.addEventListener('input', () => {
                const next = { ...resolveWireWeights(this._settings.wireWeights), [def.key]: Number(input.value) };
                value.textContent = input.value;
                presetLabel.textContent = wirePresetName(next);
                // Adopt locally first so the next render's control sync sees
                // the user's edit instead of overwriting it with stale props.
                this._settings = { ...this._settings, wireWeights: next };
                setWireWeights(next);
            });
            this.wireSliders.set(def.key, input);
            this.wireValues.set(def.key, value);
            append(row, label, input, value);
            wire.appendChild(row);
        }
        wire.appendChild(presetLabel);
        wire.appendChild(
            make(
                'p',
                'section-hint',
                'Named presets set every slider at once; moving one makes the Sloup header read Custom. Weights sync with your Eightball account when signed in.',
            ),
        );

        const stories = this.section('Theme stories', '');
        this.gallery = document.createElement('eb-theme-stories') as HTMLElement & { markActive: () => void };
        stories.appendChild(this.gallery);

        const appearance = this.section('Theme', 'Choose the palette and accent used across Eightball.');
        const themeRow = make('div', 'wire-slider-row');
        const themeLabel = make('label', 'wire-slider-label', 'Theme');
        this.themeSelect = make('select', 'theme-select');
        const themeOptions: Array<{ value: ThemeSetting; label: string }> = [
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'oled', label: 'Lights Out' },
        ];
        for (const option of themeOptions) {
            const el = make('option', null, option.label);
            el.value = option.value;
            this.themeSelect.appendChild(el);
        }
        this.themeSelect.value = this._settings.theme ?? 'system';
        this.themeSelect.id = 'theme-select';
        themeLabel.htmlFor = this.themeSelect.id;
        this.themeSelect.addEventListener('change', () => {
            setTheme(this.themeSelect?.value as ThemeSetting);
            this.syncAccentRow();
            this.gallery?.markActive();
        });
        append(themeRow, themeLabel, this.themeSelect);
        appearance.appendChild(themeRow);

        this.accentRow = make('div', 'accent-row');
        for (const entry of ACCENTS) {
            const option = make('button', 'accent-opt');
            option.type = 'button';
            option.dataset['accent'] = entry.value;
            option.setAttribute('aria-label', entry.palette.label + ' accent');
            const dot = make('span', 'accent-dot');
            dot.style.background = entry.palette.swatch;
            option.append(dot, document.createTextNode(entry.palette.label));
            option.addEventListener('click', () => {
                applyAccent(entry.value, resolveTheme(this._settings.theme));
                this.syncAccentRow();
                this.gallery?.markActive();
            });
            this.accentRow.appendChild(option);
        }
        appearance.appendChild(this.accentRow);
        this.syncAccentRow();

        this.syncHint = account.querySelector('.section-hint');
        this.tabBar = make('div', 'settings-tabs');
        this.tabBar.setAttribute('role', 'tablist');
        this.tabBar.setAttribute('aria-label', 'Settings sections');
        for (const item of SETTINGS_TABS) {
            const button = make('button', 'settings-tab', item.label);
            button.type = 'button';
            button.id = 'settings-tab-' + item.id;
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-controls', 'settings-panel-' + item.id);
            button.dataset['tab'] = item.id;
            button.addEventListener('click', () => {
                this.tab = item.id;
                this.requestUpdate('tab', null);
            });
            button.addEventListener('keydown', (event) => this.onTabKeydown(event));
            this.tabBar.appendChild(button);
        }
        this.tabPanels.set('accounts', account);
        this.tabPanels.set('servers', this.group(servers, popular));
        this.tabPanels.set('sloup', wire);
        this.tabPanels.set('appearance', this.group(stories, appearance));
        this.tabPanels.set('storage', storage);
        for (const [id, panel] of this.tabPanels) {
            panel.id = 'settings-panel-' + id;
            panel.dataset['panel'] = id;
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', 'settings-tab-' + id);
        }
        append(page, this.tabBar, ...this.tabPanels.values());
        this.renderRoot.appendChild(page);
        this.rendered = true;
        this.syncTabs();
    }

    private group(...sections: HTMLElement[]): HTMLElement {
        const panel = make('div', 'settings-panel');
        panel.append(...sections);
        return panel;
    }

    private onTabKeydown(event: KeyboardEvent): void {
        const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
        if (!keys.includes(event.key)) return;
        const index = SETTINGS_TABS.findIndex((item) => item.id === this.tab);
        const last = SETTINGS_TABS.length - 1;
        const next =
            event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? last
                  : event.key === 'ArrowRight'
                    ? (index + 1) % SETTINGS_TABS.length
                    : (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
        event.preventDefault();
        this.tab = SETTINGS_TABS[next]!.id;
        this.requestUpdate('tab', null);
        (this.tabBar.querySelector('#settings-tab-' + this.tab) as HTMLElement | null)?.focus();
    }

    private syncTabs(): void {
        for (const button of this.tabBar.querySelectorAll<HTMLElement>('.settings-tab')) {
            const selected = button.dataset['tab'] === this.tab;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
        }
        for (const [id, panel] of this.tabPanels) panel.hidden = id !== this.tab;
    }

    private syncAccentRow(): void {
        const active = getAccent();
        for (const option of this.accentRow?.querySelectorAll<HTMLElement>('.accent-opt') ?? []) {
            option.classList.toggle('active', option.dataset['accent'] === active);
        }
    }

    /** Reflects externally-changed weights/theme (e.g. companion sync) without fighting a focused control. */
    private syncWireControls(): void {
        const weights = resolveWireWeights(this._settings.wireWeights);
        for (const [key, input] of this.wireSliders) {
            if (this.renderRoot.activeElement === input) continue;
            input.value = String(weights[key]);
            const value = this.wireValues.get(key);
            if (value) value.textContent = String(weights[key]);
        }
        if (this.presetLabelEl) this.presetLabelEl.textContent = wirePresetName(weights);
        if (this.themeSelect && this.renderRoot.activeElement !== this.themeSelect) {
            this.themeSelect.value = this._settings.theme ?? 'system';
        }
        this.syncAccentRow();
        this.gallery?.markActive();
    }

    override render(): void {
        if (!this.rendered) this.build();
        this.syncTabs();
        this.syncWireControls();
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
        const activeServer = servers.find((server: any) => server.host === this._settings.instance);
        const label = this.softwareLabel();
        const version = this._site?.version ?? activeServer?.capabilities?.softwareVersion;
        this.connectedHint.replaceChildren(document.createTextNode('Connected to '));
        const strong = make('strong', null, siteName);
        this.connectedHint.appendChild(strong);
        if (label && version) this.connectedHint.appendChild(document.createTextNode(` · ${label} ${version}`));

        this.serverList.replaceChildren(...servers.map((server: any) => this.renderServerRow(server)));
        this.syncPopular(this.popularController.value.data ?? []);
    }
}

customElements.define('eb-settings-view', SettingsView);

declare global {
    interface HTMLElementTagNameMap {
        'eb-settings-view': SettingsView;
    }
}
