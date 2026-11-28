import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { fetchInterests, fetchLane, type InterestJson, type LaneResult } from '../../services/api-interests';

@customElement('interests-settings')
export class InterestsSettings extends LitElement {
    @state() private interests: InterestJson[] = [];
    @state() private lane: LaneResult | null = null;
    @state() private status = '';

    static override styles = css`
        :host {
            display: block;
            padding: 1rem;
        }
        .interest {
            padding: 0.25rem 0;
            border-bottom: 1px solid var(--border, #eee);
        }
        .weight {
            color: var(--text-muted, #888);
            font-size: 0.85rem;
        }
        .lane-row {
            padding: 0.25rem 0;
        }
        .reason {
            color: var(--text-muted, #888);
            font-size: 0.8rem;
        }
    `;

    override connectedCallback(): void {
        super.connectedCallback();
        void this.load();
        void this.loadLane();
    }

    private async load(): Promise<void> {
        try {
            this.interests = (await fetchInterests()).filter((interest) => interest.kind !== 'SOURCE');
        } catch {
            this.status = 'Failed to load interests';
        }
    }

    private async loadLane(): Promise<void> {
        try {
            this.lane = await fetchLane();
        } catch {
            this.status = 'Failed to load promoted lane';
        }
    }

    override render() {
        return html`
            <h3>Interests</h3>
            <p>Weighted topics and entities used for ranking.</p>
            ${this.status ? html`<p>${this.status}</p>` : ''}
            <h4>Your interests (${this.interests.length})</h4>
            ${this.interests.map(
                (interest) => html`<div class="interest">
                    ${interest.label} <span class="weight">${interest.weight.toFixed(2)}</span>
                </div>`,
            )}
            ${
                this.lane
                    ? html`<h4>Promoted today (${this.lane.rows.length})</h4>
                          ${this.lane.rows.map(
                              (row) => html`<div class="lane-row">
                                  ${row.articleId} <span class="reason">${row.reason}</span>
                              </div>`,
                          )}`
                    : ''
            }
        `;
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'interests-settings': InterestsSettings;
    }
}
