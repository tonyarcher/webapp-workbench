import { html, LitElement, unsafeCSS } from 'lit';
import type { TemplateResult } from 'lit';
import type { GameConfig } from '@sloan/shared';
import { defineElement } from '../shell/define';
import styles from './sl-settings-form.css?inline';

export interface SettingsSubmitDetail {
    startingCashCents: number;
    startDate: number;
    provider: string;
    quoteDelayMinutes: number;
    commissionCentsPerTrade: number;
}

const PROVIDERS = ['yahoo', 'twelvedata', 'alphaVantage'] as const;
const MAX_SYMBOL_LENGTH = 16;
const MAX_QUOTE_DELAY_MINUTES = 120;
const CENTS_PER_DOLLAR = 100;

function isValidProvider(value: string | undefined): boolean {
    if (!value) return false;
    if ((PROVIDERS as readonly string[]).includes(value)) return true;
    const trimmed = value.trim().toUpperCase();
    return trimmed.length >= 1 && trimmed.length <= MAX_SYMBOL_LENGTH;
}

function isValidCash(cents: number): boolean {
    return Number.isInteger(cents) && cents >= 1;
}

function isValidDelay(minutes: number): boolean {
    return Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_QUOTE_DELAY_MINUTES;
}

function isValidSettingsForm(
    cashCents: number,
    dateMs: number,
    provider: string | undefined,
    quoteDelayMinutes: number,
    commissionCentsPerTrade: number,
): boolean {
    if (!isValidProvider(provider)) return false;
    if (!isValidCash(cashCents)) return false;
    if (!Number.isInteger(dateMs) || dateMs <= 0 || dateMs > Date.now()) return false;
    if (!isValidDelay(quoteDelayMinutes)) return false;
    if (!Number.isInteger(commissionCentsPerTrade) || commissionCentsPerTrade < 0) return false;
    return true;
}

export class SlSettingsForm extends LitElement {
    static override styles = unsafeCSS(styles);

    static override properties = {
        config: { attribute: false },
        busy: { type: Boolean },
    };

    config: GameConfig | null = null;
    busy = false;

    private error: string | undefined;
    private startDateDraft = '';

    private get cashDraft(): string {
        return this.config !== null ? (this.config.startingCashCents / CENTS_PER_DOLLAR).toString() : '';
    }

    private get commissionDraft(): string {
        return this.config !== null ? (this.config.commissionCentsPerTrade / CENTS_PER_DOLLAR).toString() : '';
    }

    private get quoteDelayDraft(): string {
        return this.config !== null ? String(this.config.quoteDelayMinutes) : '';
    }

    private onDateInput(event: Event): void {
        this.startDateDraft = (event.target as HTMLInputElement).value;
    }

    private collectFormValues(): {
        cashInput: string | undefined;
        provider: string | undefined;
        dateMs: number;
        quoteDelayInput: string | undefined;
        commissionInput: string | undefined;
    } {
        const cashInput = this.renderRoot.querySelector<HTMLInputElement>('#cash')?.value;
        const provider = this.renderRoot.querySelector<HTMLSelectElement>('#provider')?.value;
        const quoteDelayInput = this.renderRoot.querySelector<HTMLInputElement>('#quoteDelay')?.value;
        const commissionInput = this.renderRoot.querySelector<HTMLInputElement>('#commission')?.value;
        const dateMs = this.startDateDraft
            ? Date.parse(`${this.startDateDraft}T00:00:00`)
            : (this.config?.startDate ?? 0);
        return { cashInput, provider, dateMs, quoteDelayInput, commissionInput };
    }

    private validateAndEmit(
        cashCents: number,
        dateMs: number,
        provider: string | undefined,
        quoteDelayMinutes: number,
        commissionCentsPerTrade: number,
    ): boolean {
        if (!isValidSettingsForm(cashCents, dateMs, provider, quoteDelayMinutes, commissionCentsPerTrade)) {
            this.error = 'Check the starting cash and start date values';
            return false;
        }
        this.emitSubmit(cashCents, dateMs, provider as string, quoteDelayMinutes, commissionCentsPerTrade);
        return true;
    }

    private emitSubmit(
        cashCents: number,
        dateMs: number,
        provider: string,
        quoteDelayMinutes: number,
        commissionCentsPerTrade: number,
    ): void {
        this.dispatchEvent(
            new CustomEvent<SettingsSubmitDetail>('sl-config-submit', {
                detail: {
                    startingCashCents: cashCents,
                    startDate: dateMs,
                    provider,
                    quoteDelayMinutes,
                    commissionCentsPerTrade,
                },
                bubbles: true,
                composed: true,
            }),
        );
    }

    private onSubmit(): void {
        this.error = undefined;
        if (!this.config) return;
        const { cashInput, provider, dateMs, quoteDelayInput, commissionInput } = this.collectFormValues();
        const cashCents = Math.round(Number(cashInput) * CENTS_PER_DOLLAR);
        const quoteDelayMinutes = Math.round(Number(quoteDelayInput));
        const commissionCentsPerTrade = Math.round(Number(commissionInput) * CENTS_PER_DOLLAR);
        this.validateAndEmit(cashCents, dateMs, provider, quoteDelayMinutes, commissionCentsPerTrade);
        this.requestUpdate();
    }

    private renderCashField(): TemplateResult {
        return html`<div class="field">
      <label for="cash">Starting cash (USD)</label>
      <input id="cash" type="number" min="1" step="0.01" .value=${this.cashDraft} />
    </div>`;
    }

    private renderDateField(defaultDate: string): TemplateResult {
        return html`<div class="field">
      <label for="date">Game start date</label>
      <input
        id="date"
        type="date"
        .value=${this.startDateDraft || defaultDate}
        @input=${(event: Event) => this.onDateInput(event)}
      />
      <p class="hint">
        Backdated trades before this date are not possible; the portfolio chart starts here.
      </p>
    </div>`;
    }

    private renderProviderField(): TemplateResult {
        return html`<div class="field">
      <label for="provider">Price provider</label>
      <select id="provider">
        ${PROVIDERS.map(
            (provider) => html`
            <option value=${provider} ?selected=${this.config?.provider === provider}>
              ${provider}
            </option>
          `,
        )}
      </select>
      <p class="hint">
        Providers sit behind one interface; switching is instant. Key-based providers need their env
        vars set.
      </p>
    </div>`;
    }

    private renderQuoteDelayField(): TemplateResult {
        return html`<div class="field">
      <label for="quoteDelay">Quote delay (minutes)</label>
      <input id="quoteDelay" type="number" min="0" max="120" step="1" .value=${this.quoteDelayDraft} />
      <p class="hint">Delayed quotes like Yahoo; ASAP orders wait this long then until the next market open if needed (US equities 23/5, crypto 24/7). 0 = next open with no extra wait.</p>
    </div>`;
    }

    private renderCommissionField(): TemplateResult {
        return html`<div class="field">
      <label for="commission">Commission per trade (USD)</label>
      <input id="commission" type="number" min="0" step="0.01" .value=${this.commissionDraft} />
      <p class="hint">Flat fee taken from cash on every fill (backdated and scheduled).</p>
    </div>`;
    }

    private renderForm(defaultDate: string): TemplateResult {
        return html`
      ${this.renderCashField()} ${this.renderDateField(defaultDate)} ${this.renderProviderField()}
      ${this.renderQuoteDelayField()} ${this.renderCommissionField()}
      ${this.error ? html`<div class="error">${this.error}</div>` : ''}
      <button class="submit" type="button" ?disabled=${this.busy} @click=${() => this.onSubmit()}>
        Save configuration
      </button>
    `;
    }

    override render(): TemplateResult {
        if (!this.config) return html`<p class="hint">Loading configuration…</p>`;
        const defaultDate = new Date(this.config.startDate).toISOString().slice(0, 10);
        return this.renderForm(defaultDate);
    }
}

defineElement('sl-settings-form', SlSettingsForm);
