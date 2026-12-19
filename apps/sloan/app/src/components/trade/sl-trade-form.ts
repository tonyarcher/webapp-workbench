import { html, LitElement, unsafeCSS } from 'lit';
import type { PropertyValues, TemplateResult } from 'lit';
import {
    defaultFillPriceSource,
    type FillPriceSource,
    type HoldingsEntry,
    type OrderType,
    type PlaceOrderRequest,
    type PlaceTradeRequest,
    type Quote,
    type Side,
    type SymbolSearchResult,
    type Tif,
    type TradeMode,
} from '@sloan/shared';
import { maxQtyForSide } from '../../lib/market/max-qty';
import { quoteFillPriceClient } from '../../lib/market/quote-fill';
import { SlSymbolSearch } from './sl-symbol-search';
import { defineElement } from '../shell/define';
import tradeFormStyles from './sl-trade-form-styles.css?inline';
import {
    buildBackdatedPayload,
    buildScheduledPayload,
    getValidatedQty,
    getValidatedSymbol,
    getValidatedTime,
    isCryptoSymbol,
    isValidOrderPayload,
    isValidTradePayload,
    type SubmitDetail,
} from './trade-form-submit';
import {
    renderFillSourceField,
    renderInfo,
    renderModeField,
    renderPriceFields,
    renderSharesField,
    renderTifField,
    renderWhenField,
} from './trade-form-fields';

const CENTS_PER_DOLLAR = 100;

const COIN_PICKS = [
    { symbol: 'BTC-USD', label: 'Bitcoin' },
    { symbol: 'ETH-USD', label: 'Ethereum' },
    { symbol: 'SOL-USD', label: 'Solana' },
    { symbol: 'XRP-USD', label: 'XRP' },
    { symbol: 'DOGE-USD', label: 'Dogecoin' },
    { symbol: 'SHIB-USD', label: 'Shiba Inu' },
    { symbol: 'PEPE-USD', label: 'Pepe' },
    { symbol: 'ADA-USD', label: 'Cardano' },
] as const;

export class SlTradeForm extends LitElement {
    static override styles = unsafeCSS(tradeFormStyles);

    static override properties = {
        results: { attribute: false },
        query: { type: String },
        quote: { attribute: false },
        cashCents: { type: Number },
        holdings: { attribute: false },
        busy: { type: Boolean },
        symbol: { type: String },
        searching: { type: Boolean },
        searchError: { attribute: false },
        quoteLoading: { type: Boolean },
        quoteError: { attribute: false },
        commissionCents: { type: Number },
        quoteDelayMinutes: { type: Number },
    };

    results: SymbolSearchResult[] = [];
    query = '';
    quote: Quote | null = null;
    cashCents = 0;
    holdings: HoldingsEntry[] = [];
    busy = false;
    symbol = '';
    searching = false;
    searchError: string | null = null;
    quoteLoading = false;
    quoteError: string | null = null;
    commissionCents = 0;
    quoteDelayMinutes = 15;

    private typedSymbol = '';
    private side: Side = 'buy';
    private qty = 1;
    private mode: TradeMode = 'scheduled';
    private useCalendar = false;
    private when = '';
    private orderType: OrderType = 'market';
    private tif: Tif = 'GTC';
    private limitPrice: number | undefined;
    private stopPrice: number | undefined;
    private fillPriceSource: FillPriceSource = 'ask';
    private error: string | undefined;

    override firstUpdated(): void {
        this.applyExternalSymbol();
    }

    override updated(changed: PropertyValues): void {
        if (changed.has('symbol')) this.applyExternalSymbol();
    }

    private applyExternalSymbol(): void {
        if (this.symbol === '') return;
        this.typedSymbol = this.symbol;
        const search = this.renderRoot.querySelector('sl-symbol-search');
        if (search !== null) (search as SlSymbolSearch).value = this.symbol;
    }

    private onSymbolTyped(event: CustomEvent<{ value: string }>): void {
        this.typedSymbol = event.detail.value;
    }

    private onSymbolSelected(event: CustomEvent<SymbolSearchResult>): void {
        this.typedSymbol = event.detail.symbol;
    }

    private selectSide(side: Side): void {
        this.side = side;
        this.fillPriceSource = defaultFillPriceSource(side);
        this.requestUpdate();
    }

    private selectMode(mode: TradeMode): void {
        this.mode = mode;
        if (mode === 'backdated') this.useCalendar = true;
        this.requestUpdate();
    }

    private setUseCalendar(on: boolean): void {
        this.useCalendar = on;
        if (!on) {
            this.mode = 'scheduled';
            this.when = '';
        }
        this.requestUpdate();
    }

    private selectFillSource(source: FillPriceSource): void {
        this.fillPriceSource = source;
        this.requestUpdate();
    }

    private onSubmit(): void {
        this.error = undefined;
        const symbolResult = getValidatedSymbol(this.typedSymbol);
        if (symbolResult.symbol === undefined) {
            this.error = symbolResult.error;
            return;
        }
        const qtyResult = getValidatedQty(this.qty);
        if (qtyResult.qty === undefined) {
            this.error = qtyResult.error;
            return;
        }
        const symbol = symbolResult.symbol;
        const qty = qtyResult.qty;
        if (this.useCalendar && this.mode === 'backdated') {
            const timeResult = getValidatedTime(this.when);
            if (timeResult.ms === undefined) {
                this.error = timeResult.error;
                return;
            }
            this.submitBackdated(symbol, qty, timeResult.ms);
            return;
        }
        this.submitScheduled(symbol, qty);
    }

    private submitBackdated(symbol: string, qty: number, ms: number): void {
        const payload = buildBackdatedPayload(
            symbol,
            this.side,
            qty,
            ms,
            this.orderType,
            this.limitPrice,
            this.stopPrice,
        );
        if (!isValidTradePayload(payload)) {
            this.error = 'Invalid trade details';
            return;
        }
        this.emit({ mode: 'backdated', data: payload as unknown as PlaceTradeRequest });
    }

    private submitScheduled(symbol: string, qty: number): void {
        let ms: number | undefined;
        if (this.useCalendar) {
            const timeResult = getValidatedTime(this.when);
            if (timeResult.ms === undefined) {
                this.error = timeResult.error;
                return;
            }
            if (timeResult.ms <= Date.now()) {
                this.error = 'Scheduled execution time must be in the future';
                return;
            }
            ms = timeResult.ms;
        }
        const payload = buildScheduledPayload(
            symbol,
            this.side,
            qty,
            this.orderType,
            this.tif,
            this.fillPriceSource,
            ms,
            this.limitPrice,
            this.stopPrice,
        );
        if (!isValidOrderPayload(payload)) {
            this.error = 'Invalid order details';
            return;
        }
        this.emit({ mode: 'scheduled', data: payload as unknown as PlaceOrderRequest });
    }

    private emit(detail: SubmitDetail): void {
        this.dispatchEvent(new CustomEvent<SubmitDetail>('sl-trade-submit', { detail, bubbles: true, composed: true }));
    }

    private get heldQty(): number {
        const symbol = this.typedSymbol.trim().toUpperCase();
        if (!symbol) return 0;
        const entry = this.holdings.find((holding) => holding.symbol === symbol);
        if (entry === undefined) return 0;
        return Math.max(0, entry.qty);
    }

    private onMaxQty(): void {
        if (this.side === 'sell') {
            this.applySellMax();
            return;
        }
        this.applyCashMax();
    }

    private applySellMax(): void {
        const qty = maxQtyForSide('sell', 0, 0, 0, this.heldQty);
        if (qty < 1) {
            this.error = 'No shares held';
            this.requestUpdate();
            return;
        }
        this.qty = qty;
        this.error = undefined;
        this.requestUpdate();
    }

    private sizingPrice(): number | undefined {
        if (
            (this.orderType === 'limit' || this.orderType === 'stopLimit') &&
            this.limitPrice !== undefined &&
            this.limitPrice > 0
        )
            return this.limitPrice;
        if (this.quote === null) return undefined;
        if (this.mode === 'scheduled') return quoteFillPriceClient(this.quote, this.fillPriceSource);
        return this.quote.price;
    }

    private applyCashMax(): void {
        const price = this.sizingPrice();
        if (price === undefined) {
            this.error = 'Select a symbol to size a max buy';
            this.requestUpdate();
            return;
        }
        const qty = maxQtyForSide(this.side, this.cashCents, price, this.commissionCents, this.heldQty);
        if (qty < 1) {
            this.error = this.side === 'cover' && this.heldQty >= 0 ? 'No shares held' : 'Not enough cash';
            this.requestUpdate();
            return;
        }
        this.qty = qty;
        this.error = undefined;
        this.requestUpdate();
    }

    private get estimatedCostCents(): number | undefined {
        if (!this.quote) return undefined;
        const price =
            this.mode === 'scheduled' ? quoteFillPriceClient(this.quote, this.fillPriceSource) : this.quote.price;
        const base = Math.round(this.qty * price * CENTS_PER_DOLLAR);
        if (this.side === 'buy' || this.side === 'cover') return base + this.commissionCents;
        return base;
    }

    private onCoinPick(symbol: string): void {
        this.typedSymbol = symbol;
        this.error = undefined;
        const search = this.renderRoot.querySelector('sl-symbol-search');
        if (search !== null) (search as SlSymbolSearch).value = symbol;
        this.dispatchEvent(
            new CustomEvent<SymbolSearchResult>('sl-symbol-select', {
                detail: { symbol, name: symbol, exchange: 'CRYPTO', type: 'CRYPTOCURRENCY' },
                bubbles: true,
                composed: true,
            }),
        );
        this.requestUpdate();
    }

    private renderCoinPicks(): TemplateResult {
        return html`<div class="field">
      <label>Coins</label>
      <div class="coin-picks">
        ${COIN_PICKS.map(
            (coin) =>
                html`<button type="button" class="coin-pick" @click=${() => this.onCoinPick(coin.symbol)} title=${coin.label}>${coin.symbol.replace('-USD', '')}</button>`,
        )}
      </div>
      <p class="muted" style="font-size:12px;margin:6px 0 0;color:var(--text-muted,#9aa4b2)">Bitcoin and popular coins trade 24/7.</p>
    </div>`;
    }

    private renderSymbolField(): TemplateResult {
        return html`<div class="field">
      <label>Symbol</label>
      <sl-symbol-search
        .results=${this.results}
        .query=${this.query}
        .searching=${this.searching}
        .error=${this.searchError}
        @sl-symbol-input=${(event: CustomEvent<{ value: string }>) => this.onSymbolTyped(event)}
        @sl-symbol-select=${(event: CustomEvent<SymbolSearchResult>) => this.onSymbolSelected(event)}
      ></sl-symbol-search>
    </div>`;
    }

    private sideClass(side: Side): string {
        if (side === 'buy' || side === 'cover') return 'active-buy';
        return 'active-sell';
    }

    private renderSideField(): TemplateResult {
        return html`<div class="field">
      <label>Side</label>
      <div class="segmented">
        <button type="button" class=${this.side === 'buy' ? this.sideClass('buy') : ''} @click=${() => this.selectSide('buy')}>Buy</button>
        <button type="button" class=${this.side === 'sell' ? this.sideClass('sell') : ''} @click=${() => this.selectSide('sell')}>Sell</button>
        <button type="button" class=${this.side === 'short' ? this.sideClass('short') : ''} @click=${() => this.selectSide('short')}>Short</button>
        <button type="button" class=${this.side === 'cover' ? this.sideClass('cover') : ''} @click=${() => this.selectSide('cover')}>Cover</button>
      </div>
    </div>`;
    }

    private renderOrderTypeField(): TemplateResult {
        return html`<div class="field">
      <label>Order type</label>
      <select .value=${this.orderType} @change=${(e: Event) => {
          this.orderType = (e.target as HTMLSelectElement).value as OrderType;
          this.requestUpdate();
      }}>
        <option value="market">Market</option>
        <option value="limit">Limit</option>
        <option value="stop">Stop</option>
        <option value="stopLimit">Stop-limit</option>
      </select>
    </div>`;
    }

    private getWarning(cost: number | undefined): string | undefined {
        if (cost === undefined) return undefined;
        if (this.side === 'buy' || this.side === 'cover' || this.side === 'short') {
            if (cost > this.cashCents) return 'Not enough cash for this order';
            return undefined;
        }
        const held = Math.max(0, this.heldQty);
        if (held < this.qty) return `Only ${held} share(s) held`;
        return undefined;
    }

    private get submitLabel(): string {
        if (!this.useCalendar) return 'Place order';
        if (this.mode === 'backdated') return 'Place trade';
        return 'Schedule order';
    }

    override render() {
        const cost = this.estimatedCostCents;
        const warning = this.getWarning(cost);
        const crypto = this.typedSymbol.trim().length > 0 && isCryptoSymbol(this.typedSymbol);
        return html`<div class="form">
      <p class="hint">US stocks: 23/5 (Sun 9:00 PM–Fri 8:00 PM ET, daily 8:00–9:00 PM pause). Crypto: 24/7.</p>
      ${this.renderCoinPicks()}
      ${this.renderSymbolField()}
      ${this.renderSideField()}
      ${this.renderOrderTypeField()}
      ${renderTifField(this.mode, this.tif, (value) => {
          this.tif = value;
          this.requestUpdate();
      })}
      ${renderFillSourceField(this.mode, this.fillPriceSource, (source) => this.selectFillSource(source))}
      ${renderPriceFields(
          this.orderType,
          this.limitPrice,
          this.stopPrice,
          (value) => {
              this.limitPrice = value;
          },
          (value) => {
              this.stopPrice = value;
          },
      )}
      ${renderModeField(this.mode, this.quoteDelayMinutes, crypto, (mode) => this.selectMode(mode))}
      ${renderSharesField(
          this.qty,
          this.busy,
          (value) => {
              this.qty = value;
          },
          () => this.onMaxQty(),
      )}
      ${renderWhenField(
          this.mode,
          this.useCalendar,
          this.when,
          (on) => this.setUseCalendar(on),
          (value) => {
              this.when = value;
          },
      )}
      ${renderInfo(this.quote, this.quoteError, this.quoteLoading, cost, this.cashCents)}
      ${warning ? html`<p class="warn">${warning}</p>` : ''}
      ${this.error ? html`<p class="error">${this.error}</p>` : ''}
      <button class="submit" ?disabled=${this.busy} @click=${() => this.onSubmit()}>${this.busy ? 'Placing…' : this.submitLabel}</button>
    </div>`;
    }
}

defineElement('sl-trade-form', SlTradeForm);

declare global {
    interface HTMLElementTagNameMap {
        'sl-trade-form': SlTradeForm;
    }
}
