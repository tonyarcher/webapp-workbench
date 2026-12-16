import { html, LitElement, unsafeCSS } from 'lit';
import type { TemplateResult } from 'lit';
import type { GameConfig } from '@sloan/shared';
import { fetchConfig, saveConfig } from '../../lib/api/api';
import { getQueryClient } from '../../lib/api/queryClient';
import type { SettingsSubmitDetail } from './sl-settings-form';
import './sl-settings-form';
import { defineElement } from '../shell/define';
import styles from './sl-settings-view.css?inline';

export class SlSettingsView extends LitElement {
    static override styles = unsafeCSS(styles);

    static override properties = {
        config: { attribute: false },
        busy: { attribute: false },
        error: { attribute: false },
        saved: { attribute: false },
    };

    config: GameConfig | null = null;
    busy = false;
    error: string | null = null;
    saved = false;

    override connectedCallback(): void {
        super.connectedCallback();
        void this.load();
    }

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

    override render(): TemplateResult {
        return html`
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
    `;
    }
}

defineElement('sl-settings-view', SlSettingsView);
