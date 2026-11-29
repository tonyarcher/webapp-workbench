import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
    fetchInterests,
    fetchLane,
    fetchSourcePicks,
    fetchWirePicks,
    type InterestJson,
    type LaneResult,
    type SourcePick,
    type WirePick,
} from '../../services/api-interests';
import { fetchArticleById } from '../../services/api';
import { safeHttpUrl } from '../../services/url';

@customElement('interests-settings')
export class InterestsSettings extends LitElement {
    @state() private interests: InterestJson[] = [];
    @state() private lane: LaneResult | null = null;
    @state() private sourcePicks: SourcePick[] = [];
    @state() private wirePicks: WirePick[] = [];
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
        .source-pick {
            display: grid;
            gap: 0.2rem;
            width: 100%;
            margin: 0 0 0.5rem;
            padding: 0.5rem;
            text-align: left;
        }
        .wire-pick {
            display: grid;
            gap: 0.2rem;
            margin: 0 0 0.5rem;
            padding: 0.5rem;
            color: inherit;
        }
    `;

    override connectedCallback(): void {
        super.connectedCallback();
        void this.load();
        void this.loadLane();
    }

    private async load(): Promise<void> {
        try {
            const [interests, picks] = await Promise.all([fetchInterests(), fetchSourcePicks()]);
            this.interests = interests.filter((interest) => interest.kind !== 'SOURCE');
            this.sourcePicks = picks;
            void this.loadWirePicks();
        } catch {
            this.status = 'Failed to load interests';
        }
    }

    private async loadWirePicks(): Promise<void> {
        try {
            this.wirePicks = await fetchWirePicks();
        } catch {
            this.wirePicks = [];
        }
    }

    private async loadLane(): Promise<void> {
        try {
            this.lane = await fetchLane();
        } catch {
            this.status = 'Failed to load promoted lane';
        }
    }

    private async openLaneRow(row: LaneResult['rows'][number]): Promise<void> {
        try {
            const article = await fetchArticleById(row.articleId);
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            this.status = 'This promoted article is no longer available.';
        }
    }

    private async openSourcePick(pick: SourcePick): Promise<void> {
        try {
            const article = await fetchArticleById(pick.articleId);
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            this.status = 'This source article is no longer available.';
        }
    }

    override render() {
        return html`
            <h3>Interests</h3>
            <p>Weighted topics and entities used for ranking. Selected source and wire stories appear below.</p>
            ${this.status ? html`<p>${this.status}</p>` : ''}
            <h4>Your interests (${this.interests.length})</h4>
            ${this.interests.map(
                (interest) => html`<div class="interest">
                    ${interest.label} <span class="weight">${interest.weight.toFixed(2)}</span>
                </div>`,
            )}
            <h4>From your sources (${this.sourcePicks.length})</h4>
            ${this.sourcePicks.map(
                (pick) => html`<button type="button" class="source-pick" @click=${() => void this.openSourcePick(pick)}>
                    <span>${pick.title}</span>
                    <span class="reason">${pick.sourceLabel}</span>
                </button>`,
            )}
            <h4>From the wire (${this.wirePicks.length})</h4>
            ${this.wirePicks.map((pick) => {
                const url = safeHttpUrl(pick.url);
                return url
                    ? html`<a class="wire-pick" href=${url} target="_blank" rel="noopener noreferrer">
                          <span>${pick.title}</span>
                          <span class="reason">${pick.source} · ${pick.interest}</span>
                      </a>`
                    : '';
            })}
            ${
                this.lane
                    ? html`<h4>Promoted today (${this.lane.rows.length})</h4>
                          ${this.lane.rows.map(
                              (
                                  row,
                              ) => html`<button type="button" class="source-pick" @click=${() => void this.openLaneRow(row)}>
                                  <span>${row.title}</span>
                                  <span class="reason">${row.reason}</span>
                              </button>`,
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
