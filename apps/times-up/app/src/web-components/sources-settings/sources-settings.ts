import { LitElement, html, css, type TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
    approveSourceFeed,
    fetchInterestSources,
    fetchSourceCandidates,
    previewSourceApproval,
    undoSourceApproval,
    type CandidateFeedJson,
    type InterestSourceJson,
    type SourceApprovalPreview,
} from '../../services/api-interests';

import { loadSourceApprovals, saveSourceApprovals } from '../../services/source-approvals';

@customElement('sources-settings')
export class SourcesSettings extends LitElement {
    @state() private sources: InterestSourceJson[] = [];
    @state() private candidates = new Map<string, CandidateFeedJson[]>();
    @state() private selected = new Map<string, string>();
    @state() private previews = new Map<string, SourceApprovalPreview>();
    @state() private approvals = loadSourceApprovals();
    @state() private busy = new Set<string>();
    @state() private loading = true;
    @state() private error = '';
    @state() private notice = '';

    static override styles = css`
        :host {
            display: block;
            padding: 1rem;
        }
        .actions {
            margin: 0 0 1rem;
        }
        .source-row {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            gap: 0.5rem;
            padding: 0.6rem 0;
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
        .source-host,
        .source-actions,
        .candidates {
            grid-column: 1 / -1;
        }
        .source-actions,
        .candidate-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 0.5rem;
            align-items: end;
        }
        .candidates {
            display: grid;
            gap: 0.5rem;
        }
        .candidate {
            display: grid;
            grid-template-columns: auto minmax(0, 1fr);
            gap: 0.5rem;
        }
        .candidate-meta,
        .approval-preview {
            color: var(--text-muted, #888);
            font-size: 0.85rem;
        }
        button,
        input {
            font: inherit;
        }
        button:focus-visible,
        input:focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
        }
    `;

    override connectedCallback(): void {
        super.connectedCallback();
        void this.load();
    }

    private async load(): Promise<void> {
        this.loading = true;
        try {
            this.sources = await fetchInterestSources();
            this.error = '';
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

    private setBusy(id: string, value: boolean): void {
        this.busy = value ? new Set(this.busy).add(id) : new Set([...this.busy].filter((item) => item !== id));
    }

    private async findFeeds(source: InterestSourceJson): Promise<void> {
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        try {
            const result = await fetchSourceCandidates(source.id);
            this.candidates = new Map(this.candidates).set(source.id, result.feeds);
            this.selected = new Map([...this.selected].filter(([id]) => id !== source.id));
            if (!result.feeds.length) this.notice = `No feeds found for ${source.label}.`;
        } catch (err) {
            this.error = err instanceof Error ? err.message : 'Feed discovery failed';
        } finally {
            this.setBusy(source.id, false);
        }
    }

    private async previewSource(source: InterestSourceJson): Promise<void> {
        const url = this.selected.get(source.id);
        if (!url) return;
        const candidate = this.candidates.get(source.id)?.find((feed) => feed.url === url);
        if (!candidate) return;
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        try {
            const preview = await previewSourceApproval(source.id, candidate.url, candidate.title);
            this.previews = new Map(this.previews).set(source.id, preview);
        } catch (err) {
            this.error = err instanceof Error ? err.message : 'Approval preview failed';
        } finally {
            this.setBusy(source.id, false);
        }
    }

    private async approveSource(source: InterestSourceJson): Promise<void> {
        const url = this.selected.get(source.id);
        if (!url || !this.previews.has(source.id)) return;
        const candidate = this.candidates.get(source.id)?.find((feed) => feed.url === url);
        if (!candidate) return;
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        try {
            const result = await approveSourceFeed(source.id, candidate.url, candidate.title);
            this.approvals = new Map(this.approvals).set(source.id, { ...result, sourceId: source.id });
            saveSourceApprovals(this.approvals);
            this.notice = `Source approved: ${source.label}.`;
            this.previews = new Map([...this.previews].filter(([id]) => id !== source.id));
            this.candidates = new Map([...this.candidates].filter(([id]) => id !== source.id));
            await this.load();
        } catch (err) {
            this.error = err instanceof Error ? err.message : 'Source approval failed';
        } finally {
            this.setBusy(source.id, false);
        }
    }

    private async undoSource(source: InterestSourceJson): Promise<void> {
        const approval = this.approvals.get(source.id);
        if (!approval) return;
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        try {
            await undoSourceApproval(approval.approvalId);
            this.approvals = new Map([...this.approvals].filter(([id]) => id !== source.id));
            saveSourceApprovals(this.approvals);
            this.notice = `Source approval undone: ${source.label}.`;
            await this.load();
        } catch (err) {
            this.error = err instanceof Error ? err.message : 'Undo failed';
        } finally {
            this.setBusy(source.id, false);
        }
    }

    private candidateList(source: InterestSourceJson): TemplateResult | '' {
        const feeds = this.candidates.get(source.id) ?? [];
        if (!feeds.length) return '';
        return html`<div class="candidates">
            ${feeds.map(
                (feed) => html`<label class="candidate">
                    <input
                        type="radio"
                        name=${`source-${source.id}`}
                        .checked=${this.selected.get(source.id) === feed.url}
                        @change=${() => {
                            this.selected = new Map(this.selected).set(source.id, feed.url);
                            this.previews = new Map([...this.previews].filter(([id]) => id !== source.id));
                        }}
                    />
                    <span>
                        ${feed.title}
                        <span class="candidate-meta">
                            ${feed.type}${feed.recentTitles.length ? html` · ${feed.recentTitles.join(' · ')}` : ''}
                        </span>
                    </span>
                </label>`,
            )}
            <div class="candidate-actions">
                ${
                    this.previews.has(source.id)
                        ? html`<span class="approval-preview">${this.previews.get(source.id)?.reason}</span>`
                        : ''
                }
                <button
                    type="button"
                    ?disabled=${this.busy.has(source.id) || !this.selected.has(source.id)}
                    @click=${() => void (this.previews.has(source.id) ? this.approveSource(source) : this.previewSource(source))}
                >
                    ${this.previews.has(source.id) ? 'Use this source' : 'Preview approval'}
                </button>
            </div>
        </div>`;
    }

    private sourceRow(source: InterestSourceJson): TemplateResult {
        return html`<div class="source-row">
            <span class="source-label">${source.label}</span>
            <span class="source-status">${this.statusOf(source)}</span>
            ${source.host ? html`<span class="source-host">${source.host}</span>` : ''}
            ${
                this.approvals.has(source.id)
                    ? html`<div class="source-actions">
                      <button type="button" ?disabled=${this.busy.has(source.id)} @click=${() => void this.undoSource(source)}>
                          Undo approval
                      </button>
                  </div>`
                    : ''
            }
            ${
                !source.feedId
                    ? html`<div class="source-actions">
                          <button
                              type="button"
                              ?disabled=${!source.resolved || this.busy.has(source.id)}
                              @click=${() => void this.findFeeds(source)}
                          >
                              Find feeds
                          </button>
                      </div>
                      ${this.candidateList(source)}`
                    : ''
            }
        </div>`;
    }

    override render() {
        return html`
            <h3>Sources</h3>
            <p>Publishers and outlets. Approved feeds run in the background; selected articles appear under Interests.</p>
            <div class="actions"><button type="button" ?disabled=${this.loading} @click=${() => void this.load()}>Refresh</button></div>
            ${this.loading ? html`<p>Loading…</p>` : ''}
            ${this.error ? html`<p role="alert">${this.error}</p>` : ''}
            ${this.notice ? html`<p role="status">${this.notice}</p>` : ''}
            <h4>Your sources (${this.sources.length})</h4>
            ${this.sources.map((source) => this.sourceRow(source))}
        `;
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'sources-settings': SourcesSettings;
    }
}
