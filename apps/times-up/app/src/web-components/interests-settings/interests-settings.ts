import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
    fetchInterests,
    fetchInterestSources,
    previewInterests,
    importInterests,
    fetchLane,
    type InterestJson,
    type InterestSourceJson,
    type LaneResult,
    type ImportResult,
} from '../../services/api-interests';

@customElement('interests-settings')
export class InterestsSettings extends LitElement {
    @state() private interests: InterestJson[] = [];
    @state() private sources: InterestSourceJson[] = [];
    @state() private topics = '';
    @state() private sourceText = '';
    @state() private busy = false;
    @state() private status = '';
    @state() private report: ImportResult | null = null;
    @state() private lane: LaneResult | null = null;

    static override styles = css`
        :host { display: block; padding: 1rem; }
        textarea { width: 100%; min-height: 200px; margin-bottom: 0.5rem; font-family: monospace; font-size: 0.85rem; }
        button { margin-right: 0.5rem; }
        .interest { padding: 0.25rem 0; border-bottom: 1px solid var(--border, #eee); }
        .weight { color: var(--text-muted, #888); font-size: 0.85rem; }
        .lane-row { padding: 0.25rem 0; }
        .reason { color: var(--text-muted, #888); font-size: 0.8rem; }
        .source-profile { padding: 0.25rem 0; border-bottom: 1px solid var(--border, #eee); }
    `;

    override connectedCallback(): void {
        super.connectedCallback();
        void this.load();
        void this.loadLane();
    }

    private async load(): Promise<void> {
        try {
            [this.interests, this.sources] = await Promise.all([fetchInterests(), fetchInterestSources()]);
        } catch {
            this.status = 'Failed to load interests';
        }
    }

    private async doPreview(): Promise<void> {
        this.busy = true;
        this.status = '';
        try {
            this.report = await previewInterests(this.topics, this.sourceText);
            this.status = 'Preview ready. Nothing has been saved.';
        } catch {
            this.report = null;
            this.status = 'Preview failed';
        } finally {
            this.busy = false;
        }
    }

    private async doApply(): Promise<void> {
        if (!this.report) return;
        this.busy = true;
        this.status = '';
        try {
            const r = await importInterests(this.topics, this.sourceText);
            this.report = r;
            this.status = r.applied
                ? `Imported: ${r.topics.unique} topics, ${r.sources.unique} sources`
                : 'Already imported. No duplicate interests were created.';
            [this.interests, this.sources] = await Promise.all([fetchInterests(), fetchInterestSources()]);
        } catch {
            this.status = 'Import failed';
        } finally {
            this.busy = false;
        }
    }

    private clearPreview(): void {
        this.report = null;
        this.status = '';
    }

    private async onFile(event: Event, target: 'topics' | 'sources'): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;
        const text = await file.text();
        if (target === 'topics') this.topics = text;
        else this.sourceText = text;
        this.clearPreview();
        input.value = '';
    }

    private async loadLane(): Promise<void> {
        try {
            this.lane = await fetchLane();
        } catch {
            this.status = 'Failed to load lane';
        }
    }

    private sourceStatus(source: InterestSourceJson): string {
        if (source.feedId) return 'Feed linked';
        if (source.validated) return 'Feed found';
        if (source.resolved) return 'Publisher resolved';
        return 'Not resolved yet';
    }

    override render() {
        return html`
            <h3>Topics &amp; sources</h3>
            <p>Import followed topics and sources from exported lists.</p>
            <textarea .value=${this.topics} @input=${(e: Event) => {
                this.topics = (e.target as HTMLTextAreaElement).value;
                this.clearPreview();
            }} placeholder="Topics (one per line)"></textarea>
            <input type="file" accept=".txt" @change=${(e: Event) => void this.onFile(e, 'topics')} />
            <textarea .value=${this.sourceText} @input=${(e: Event) => {
                this.sourceText = (e.target as HTMLTextAreaElement).value;
                this.clearPreview();
            }} placeholder="Sources (one per line)"></textarea>
            <input type="file" accept=".txt" @change=${(e: Event) => void this.onFile(e, 'sources')} />
            <button ?disabled=${this.busy} @click=${() => void this.doPreview()}>Preview</button>
            <button ?disabled=${this.busy || !this.report} @click=${() => void this.doApply()}>Apply import</button>
            <button @click=${() => void this.loadLane()}>Load promoted lane</button>
            ${this.status ? html`<p>${this.status}</p>` : ''}
            ${
                this.report
                    ? html`
                          <div class="report">
                              <p>Topics: ${this.report.topics.count} lines, ${this.report.topics.unique} unique, ${this.report.topics.duplicates} duplicates, ${this.report.topics.quarantined} quarantined</p>
                              <p>Sources: ${this.report.sources.count} lines, ${this.report.sources.unique} unique, ${this.report.sources.duplicates} duplicates, ${this.report.sources.quarantined} quarantined</p>
                              ${
                                  [...this.report.topics.quarantinedRows, ...this.report.sources.quarantinedRows].length
                                      ? html`<ul>${[
                                            ...this.report.topics.quarantinedRows,
                                            ...this.report.sources.quarantinedRows,
                                        ].map((row) => html`<li>${row.label}: ${row.reason}</li>`)}</ul>`
                                      : ''
                              }
                          </div>
                      `
                    : ''
            }
            <h4>Topics and other interests (${this.interests.filter((i) => i.kind !== 'SOURCE').length})</h4>
            ${this.interests
                .filter((i) => i.kind !== 'SOURCE')
                .map(
                    (i) =>
                        html`<div class="interest">${i.label} <span class="weight">${i.weight.toFixed(2)}</span></div>`,
                )}
            <h4>Sources (${this.sources.length})</h4>
            ${this.sources.map(
                (source) => html`<div class="source-profile">
                    ${source.label}
                    <span class="reason">${this.sourceStatus(source)}${source.host ? ` · ${source.host}` : ''}</span>
                </div>`,
            )}
            ${
                this.lane
                    ? html`
                <h4>Promoted today (${this.lane.rows.length})</h4>
                ${this.lane.rows.map((r) => html`<div class="lane-row">${r.articleId} <span class="reason">${r.reason}</span></div>`)}
            `
                    : ''
            }
        `;
    }
}
