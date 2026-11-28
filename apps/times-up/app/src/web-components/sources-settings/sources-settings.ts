import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { fetchInterestSources, type InterestSourceJson } from '../../services/api-interests';

@customElement('sources-settings')
export class SourcesSettings extends LitElement {
    @state() private sources: InterestSourceJson[] = [];
    @state() private loading = true;
    @state() private error = '';

    static override styles = css`
        :host {
            display: block;
            padding: 1rem;
        }
        .source-row {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            gap: 0.5rem;
            padding: 0.4rem 0;
            border-bottom: 1px solid var(--border, #eee);
        }
        .source-label {
            overflow-wrap: anywhere;
        }
        .source-status,
        .source-host {
            color: var(--text-muted, #888);
            font-size: 0.85rem;
        }
        .source-host {
            grid-column: 1 / -1;
        }
    `;

    override connectedCallback(): void {
        super.connectedCallback();
        void this.load();
    }

    private async load(): Promise<void> {
        try {
            this.sources = await fetchInterestSources();
        } catch {
            this.error = 'Failed to load sources';
        } finally {
            this.loading = false;
        }
    }

    private statusOf(source: InterestSourceJson): string {
        if (source.feedId) return 'Feed linked';
        if (source.validated) return 'Feed found';
        if (source.resolved) return 'Publisher resolved';
        return 'Not resolved yet';
    }

    override render() {
        return html`
            <h3>Sources</h3>
            <p>Publishers and outlets. Source profiles are separate from topic interests.</p>
            ${this.loading ? html`<p>Loading…</p>` : ''}
            ${this.error ? html`<p>${this.error}</p>` : ''}
            <h4>Your sources (${this.sources.length})</h4>
            ${this.sources.map(
                (source) => html`<div class="source-row">
                    <span class="source-label">${source.label}</span>
                    <span class="source-status">${this.statusOf(source)}</span>
                    ${source.host ? html`<span class="source-host">${source.host}</span>` : ''}
                </div>`,
            )}
        `;
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'sources-settings': SourcesSettings;
    }
}
