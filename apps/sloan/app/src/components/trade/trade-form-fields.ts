import { html } from 'lit';
import type { TemplateResult } from 'lit';
import type { FillPriceSource, OrderType, Quote, Tif, TradeMode } from '@sloan/shared';
import { fmtMoney, fmtPrice } from '../../lib/market/format';

export function renderTifField(mode: TradeMode, tif: Tif, setTif: (value: Tif) => void): TemplateResult {
    if (mode !== 'scheduled') {
        const empty = html``;
        return empty;
    }
    return html`<div class="field">
      <label>Time in force</label>
      <div class="segmented">
        <button type="button" class=${tif === 'DAY' ? 'active-mode' : ''} @click=${() => setTif('DAY')}>Day</button>
        <button type="button" class=${tif === 'GTC' ? 'active-mode' : ''} @click=${() => setTif('GTC')}>GTC</button>
      </div>
    </div>`;
}

export function renderFillSourceField(
    mode: TradeMode,
    fillPriceSource: FillPriceSource,
    select: (source: FillPriceSource) => void,
): TemplateResult {
    if (mode !== 'scheduled') return html``;
    return html`<div class="field">
      <label>Fill price</label>
      <div class="segmented">
        <button type="button" class=${fillPriceSource === 'last' ? 'active-mode' : ''} @click=${() => select('last')}>Last</button>
        <button type="button" class=${fillPriceSource === 'bid' ? 'active-mode' : ''} @click=${() => select('bid')}>Bid</button>
        <button type="button" class=${fillPriceSource === 'ask' ? 'active-mode' : ''} @click=${() => select('ask')}>Ask</button>
        <button type="button" class=${fillPriceSource === 'mid' ? 'active-mode' : ''} @click=${() => select('mid')}>Mid</button>
      </div>
    </div>`;
}

export function renderPriceFields(
    orderType: OrderType,
    limitPrice: number | undefined,
    stopPrice: number | undefined,
    onLimit: (value: number | undefined) => void,
    onStop: (value: number | undefined) => void,
): TemplateResult {
    const showLimit = orderType === 'limit' || orderType === 'stopLimit';
    const showStop = orderType === 'stop' || orderType === 'stopLimit';
    return html`${
        showLimit
            ? html`<div class="field"><label>Limit price</label><input type="number" min="0" step="0.01" .value=${limitPrice !== undefined ? String(limitPrice) : ''} @input=${(
                  e: Event,
              ) => {
                  const v = (e.target as HTMLInputElement).value;
                  onLimit(v ? Number(v) : undefined);
              }} /></div>`
            : ''
    }${
        showStop
            ? html`<div class="field"><label>Stop price</label><input type="number" min="0" step="0.01" .value=${stopPrice !== undefined ? String(stopPrice) : ''} @input=${(
                  e: Event,
              ) => {
                  const v = (e.target as HTMLInputElement).value;
                  onStop(v ? Number(v) : undefined);
              }} /></div>`
            : ''
    }`;
}

export function renderModeField(
    mode: TradeMode,
    quoteDelayMinutes: number,
    crypto: boolean,
    selectMode: (mode: TradeMode) => void,
): TemplateResult {
    const scheduledHint = crypto
        ? `Fills now after a ${quoteDelayMinutes} minute delay. Crypto trades 24/7. Check Choose date/time only to pick another moment.`
        : `Fills at the next market open after a ${quoteDelayMinutes} minute delay (US equities trade 23/5). Check Choose date/time only to pick another moment.`;
    return html`<div class="field">
      <label>Mode</label>
      <div class="segmented">
        <button type="button" class=${mode === 'backdated' ? 'active-mode' : ''} @click=${() => selectMode('backdated')}>Backdated</button>
        <button type="button" class=${mode === 'scheduled' ? 'active-mode' : ''} @click=${() => selectMode('scheduled')}>Scheduled</button>
      </div>
      <p class="muted" style="font-size:12px;margin:6px 0 0;color:var(--text-muted,#9aa4b2)">
        ${mode === 'backdated' ? 'Fills at the close of the trading day on/after the chosen date.' : scheduledHint}
      </p>
    </div>`;
}

export function renderSharesField(
    qty: number,
    busy: boolean,
    onInput: (value: number) => void,
    onMax: () => void,
): TemplateResult {
    return html`<div class="field">
      <label>Shares</label>
      <div class="shares-row">
        <input type="number" min="1" step="1" .value=${String(qty)} @input=${(event: Event) => {
            onInput(Number((event.target as HTMLInputElement).value));
        }} />
        <button type="button" class="max" ?disabled=${busy} @click=${() => onMax()}>Max</button>
      </div>
    </div>`;
}

export function renderWhenField(
    mode: TradeMode,
    useCalendar: boolean,
    when: string,
    setUseCalendar: (on: boolean) => void,
    setWhen: (value: string) => void,
): TemplateResult {
    return html`<div class="field">
      <label class="when-toggle">
        <input type="checkbox" .checked=${useCalendar} @change=${(event: Event) => setUseCalendar((event.target as HTMLInputElement).checked)} />
        Choose date/time
      </label>
      ${useCalendar ? renderWhenInput(mode, when, setWhen) : html`<p class="muted hint">Uses right now.</p>`}
    </div>`;
}

function renderWhenInput(mode: TradeMode, when: string, setWhen: (value: string) => void): TemplateResult {
    const label = mode === 'backdated' ? 'Trade date/time' : 'Execute at';
    const view = html`
      <label>${label}</label>
      <input type="datetime-local" .value=${when} @input=${(event: Event) => {
          setWhen((event.target as HTMLInputElement).value);
      }} />
    `;
    return view;
}

export function renderQuoteContent(
    quote: Quote | null,
    quoteError: string | null,
    quoteLoading: boolean,
    cost: number | undefined,
): TemplateResult {
    if (quote) return renderQuoteDetails(quote, cost);
    if (quoteError !== null) return html`<span class="error">${quoteError}</span>`;
    if (quoteLoading) return html`<span class="muted">Loading quote…</span>`;
    return html`<span class="muted">Select a symbol to see the current price.</span>`;
}

export function renderQuoteDetails(quote: Quote, cost: number | undefined): TemplateResult {
    const hasBidAsk = quote.bid !== undefined || quote.ask !== undefined;
    const priceLine = hasBidAsk ? renderBidAskLine(quote) : html`${fmtPrice(quote.price)}`;
    return html`<div>
      ${quote.name} — ${priceLine}
      ${cost !== undefined ? html` · Est. ${fmtMoney(cost)}` : ''}
    </div>`;
}

export function renderBidAskLine(quote: Quote): TemplateResult {
    const parts: string[] = [];
    parts.push(`Last ${fmtPrice(quote.price)}`);
    if (quote.bid !== undefined) parts.push(`Bid ${fmtPrice(quote.bid)}`);
    if (quote.ask !== undefined) parts.push(`Ask ${fmtPrice(quote.ask)}`);
    return html`${parts.join(' · ')}`;
}

export function renderInfo(
    quote: Quote | null,
    quoteError: string | null,
    quoteLoading: boolean,
    cost: number | undefined,
    cashCents: number,
): TemplateResult {
    return html`<div class="info">
      ${renderQuoteContent(quote, quoteError, quoteLoading, cost)}
      <div class="muted">Cash available: ${fmtMoney(cashCents)}</div>
    </div>`;
}
