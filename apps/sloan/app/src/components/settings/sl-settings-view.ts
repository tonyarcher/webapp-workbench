import { html, LitElement, unsafeCSS } from 'lit';
import type { TemplateResult } from 'lit';
import type { GameConfig } from '@sloan/shared';
import { fetchConfig, saveConfig } from '../../lib/api/api';
import { getQueryClient } from '../../lib/api/queryClient';
import { ACCENTS, applyAccent, getAccent } from '../../lib/theme/accent';
import { applyTheme, readTheme, resolveTheme } from '../../lib/theme/theme';
import type { SlThemeStories } from '../theme-stories/sl-theme-stories';
import type { ThemePreference } from 'gateway-umbrella';
import type { SettingsSubmitDetail } from './sl-settings-form';
import './sl-settings-form';
import '../theme-stories/sl-theme-stories';
import { defineElement } from '../shell/define';
import styles from './sl-settings-view.css?inline';

const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'oled', label: 'Lights Out' },
];

export class SlSettingsView extends LitElement {
    static override styles = unsafeCSS(styles);

    static override properties = {
        config: { attribute: false },
        busy: { attribute: false },
        error: { attribute: false },
        saved: { attribute: false },
        themePreference: { attribute: false },
        accent: { attribute: false },
    };

    config: GameConfig | null = null;
    busy = false;
    error: string | null = null;
    saved = false;
    themePreference: ThemePreference = readTheme();
    accent: (typeof ACCENTS)[number]['value'] = getAccent();

    override connectedCallback(): void {
        super.connectedCallback();
        void this.load();
    }

    private readonly onThemeChange = (event: Event): void => {
        const theme = (event.target as HTMLSelectElement).value as ThemePreference;
        this.themePreference = theme;
        applyTheme(theme);
        this.syncStories();
    };

    private readonly onAccentPick = (value: (typeof ACCENTS)[number]['value']): void => {
        applyAccent(value, resolveTheme(this.themePreference));
        this.accent = value;
        this.syncStories();
    };

    private syncStories(): void {
        const gallery = this.renderRoot?.querySelector('sl-theme-stories') as SlThemeStories | null;
        if (!gallery) return;
        gallery.theme = resolveTheme(this.themePreference);
        gallery.accent = this.accent;
    }

    private readonly onStoryPick = (): void => {
        this.themePreference = readTheme();
        this.accent = getAccent();
    };

    private async load(): Promise<void> {
        try {
            const config = await getQueryClient().fetchQuery({
                queryKey: ['config'],
                queryFn: () => fetchConfig(),
            });
            if (this.isConnected) this.config = config;
        } catch (err) {
            if (this.isConnected) this.error = err instanceof Error ? err.message : String(err);
        }
    }

    private setError(err: unknown): void {
        this.error = err instanceof Error ? err.message : String(err);
    }

    private async onSubmit(event: CustomEvent<SettingsSubmitDetail>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.error = null;
        this.saved = false;
        try {
            await saveConfig(event.detail);
        } catch (err) {
            if (this.isConnected) {
                this.setError(err);
                this.busy = false;
            }
            return;
        }
        if (this.isConnected) this.saved = true;
        await this.refreshAfterSave();
    }

    private async refreshAfterSave(): Promise<void> {
        const client = getQueryClient();
        await client.invalidateQueries({ queryKey: ['config'] });
        await client.invalidateQueries({ queryKey: ['portfolio'] });
        await client.invalidateQueries({ queryKey: ['holdings'] });
        try {
            const config = await client.fetchQuery({ queryKey: ['config'], queryFn: () => fetchConfig() });
            if (this.isConnected) this.config = config;
        } catch (err) {
            if (this.isConnected) this.setError(err);
        }
        if (this.isConnected) this.busy = false;
    }

    private renderAppearance(): TemplateResult {
        const swatches = ACCENTS.map((entry) => {
            const active = entry.value === this.accent;
            const swatch = html`
          <button
            type="button"
            class="accent-opt ${active ? 'active' : ''}"
            data-accent=${entry.value}
            aria-label="${entry.palette.label} accent"
            @click=${() => this.onAccentPick(entry.value)}
          >
            <span class="accent-dot" style="background: ${entry.palette.swatch}"></span>
            ${entry.palette.label}
          </button>
        `;
            return swatch;
        });
        const options = THEME_OPTIONS.map(
            (option) =>
                html`<option value=${option.value} ?selected=${option.value === this.themePreference}>
                  ${option.label}
                </option>`,
        );
        const appearance = html`
      <h2>Appearance</h2>
      <div class="card">
        <label for="sl-theme-select">Theme</label>
        <select id="sl-theme-select" @change=${this.onThemeChange}>${options}</select>
        <div class="accent-row">${swatches}</div>
        <sl-theme-stories @sl-theme-change=${this.onStoryPick}></sl-theme-stories>
      </div>
    `;
        return appearance;
    }

    override render(): TemplateResult {
        const view = html`
      <h1>Settings</h1>
      <div class="card">
        <sl-settings-form
          .config=${this.config}
          .busy=${this.busy}
          @sl-config-submit=${this.onSubmit}
        ></sl-settings-form>
        ${this.error ? html`<div class="error">${this.error}</div>` : ''}
        ${this.saved ? html`<div class="positive">Configuration saved.</div>` : ''}
      </div>
      ${this.renderAppearance()}
    `;
        return view;
    }
}

defineElement('sl-settings-view', SlSettingsView);

declare global {
    interface HTMLElementTagNameMap {
        'sl-settings-view': SlSettingsView;
    }
}
