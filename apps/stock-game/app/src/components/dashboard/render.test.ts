// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const { setDataSpy, applyOptionsSpy } = vi.hoisted(() => ({ setDataSpy: vi.fn(), applyOptionsSpy: vi.fn() }));

vi.mock('lightweight-charts', () => ({
    ColorType: { Solid: 0 },
    LineSeries: {},
    createChart: () => ({
        addSeries: () => ({ setData: setDataSpy, applyOptions: applyOptionsSpy }),
        remove: () => {},
    }),
}));

import './sg-portfolio-chart';
import '../portfolio/sg-holdings-table';
import '../trade/sg-symbol-search';
import '../orders/sg-trades-table';
import '../orders/sg-orders-table';
import '../trade/sg-trade-form';
import '../settings/sg-settings-form';
import { SgPortfolioChart } from './sg-portfolio-chart';
import { SgHoldingsTable } from '../portfolio/sg-holdings-table';
import { SgSymbolSearch } from '../trade/sg-symbol-search';
import { SgTradesTable } from '../orders/sg-trades-table';
import { SgOrdersTable } from '../orders/sg-orders-table';
import { SgTradeForm } from '../trade/sg-trade-form';
import { SgSettingsForm } from '../settings/sg-settings-form';
import type { HoldingsEntry, Order, Quote, SymbolSearchResult, Trade } from '@stock-game/shared';

const AFFORDABLE_CASH_CENTS = 1_000_000;
const SHARE_PRICE_CENTS = 234.56;
const FUTURE_EXECUTE_MS = 60_000;
const POINTS_VALUE = 200;

const QUOTE: Quote = {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    price: 234.56,
    currency: 'USD',
    exchange: 'NasdaqGS',
    time: Date.parse('2024-01-02T14:30:00Z'),
    delayMinutes: 15,
};

const RESULT: SymbolSearchResult = {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    exchange: 'NMS',
    type: 'EQUITY',
};

const HOLDING: HoldingsEntry = {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    qty: 10,
    avgCostCents: 10000,
    costBasisCents: 100000,
    currentPrice: 234.56,
    marketValueCents: 234560,
    unrealizedPnlCents: 134560,
    unrealizedPnlPct: 134.56,
};

const TRADE: Trade = {
    id: 1,
    symbol: 'AAPL',
    side: 'buy',
    qty: 10,
    price: 100,
    cashDeltaCents: -100000,
    mode: 'backdated',
    executedAt: Date.parse('2024-01-02T14:30:00Z'),
    createdAt: Date.parse('2024-01-03T00:00:00Z'),
};

const ORDER: Order = {
    id: 1,
    symbol: 'AAPL',
    side: 'buy',
    qty: 10,
    executeAt: Date.now() + FUTURE_EXECUTE_MS,
    status: 'pending',
    createdAt: Date.now(),
    tradeId: null,
    orderType: 'market',
    tif: 'GTC',
    limitPrice: null,
    stopPrice: null,
    expiresAt: null,
    fillPriceSource: 'ask',
};

function mount<T extends HTMLElement>(tag: string, props: Partial<T> = {}): T {
    const el = document.createElement(tag) as T;
    for (const [key, value] of Object.entries(props)) {
        (el as unknown as Record<string, unknown>)[key] = value;
    }
    document.body.appendChild(el);
    return el;
}

async function tick(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('custom elements render and react to properties', () => {
    it('sg-symbol-search renders results, searching, error, and no-match states', async () => {
        const el = mount<SgSymbolSearch>('sg-symbol-search', {
            value: 'aapl',
            query: 'aapl',
            open: true,
            results: [RESULT],
        });
        await tick();
        expect(el.shadowRoot?.textContent).toContain('AAPL');

        el.searching = true;
        await tick();
        expect(el.shadowRoot?.textContent).toContain('Searching');

        el.searching = false;
        el.error = 'rate limited';
        await tick();
        expect(el.shadowRoot?.textContent).toContain('rate limited');

        el.error = null;
        el.results = [];
        await tick();
        expect(el.shadowRoot?.textContent).toContain('No matches');
        el.remove();
    });

    it('sg-symbol-search suppresses stale results while the input diverges from the query', async () => {
        const el = mount<SgSymbolSearch>('sg-symbol-search', {
            value: 'aapl',
            query: 'aapl',
            open: true,
            results: [RESULT],
        });
        await tick();
        expect(el.shadowRoot?.textContent).toContain('AAPL');

        el.value = 'aaplx';
        await tick();
        expect(el.shadowRoot?.textContent).toContain('Searching');
        expect(el.shadowRoot?.textContent).not.toContain('Apple Inc.');
        el.remove();
    });

    it('sg-symbol-search emits sg-symbol-select on result click', async () => {
        const el = mount<SgSymbolSearch>('sg-symbol-search', {
            value: 'aapl',
            query: 'aapl',
            open: true,
            results: [RESULT],
        });
        await tick();
        let detail: unknown;
        el.addEventListener('sg-symbol-select', (event) => {
            detail = (event as CustomEvent).detail;
        });
        const item = el.shadowRoot?.querySelector('li > button.result');
        expect(item).not.toBeNull();
        item?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
        expect(detail).toEqual(RESULT);
        el.remove();
    });

    it('sg-trade-form renders fields and reacts to quote changes', async () => {
        const el = mount<SgTradeForm>('sg-trade-form', { cashCents: 100_000, quote: QUOTE });
        await tick();
        const root = el.shadowRoot;
        expect(root).not.toBeNull();
        expect(root?.textContent).toContain('Apple Inc.');
        expect(root?.textContent).toContain('Cash available');
        expect(root?.textContent).toContain('$234.56');
        expect(root?.textContent).toContain('Choose date/time');
        expect(root?.textContent).toContain('Uses right now');
        expect(root?.querySelector('input[type="datetime-local"]')).toBeNull();

        el.quote = { ...QUOTE, price: 999 };
        await tick();
        expect(root?.textContent).toContain('$999.00');
        el.remove();
    });

    it('sg-trade-form shows quote loading and error states', async () => {
        const el = mount<SgTradeForm>('sg-trade-form', { quoteLoading: true });
        await tick();
        expect(el.shadowRoot?.textContent).toContain('Loading quote');

        el.quoteLoading = false;
        el.quoteError = 'Yahoo failed';
        await tick();
        expect(el.shadowRoot?.textContent).toContain('Yahoo failed');
        el.remove();
    });

    it('sg-holdings-table rows are reachable and openable from the keyboard', async () => {
        const el = mount<SgHoldingsTable>('sg-holdings-table', { holdings: [HOLDING] });
        await tick();
        const row = el.shadowRoot?.querySelector('tbody tr');
        expect(row?.getAttribute('tabindex')).toBe('0');
        expect(row?.getAttribute('aria-label')).toBe(`Open ${HOLDING.symbol}`);

        let detail: unknown;
        el.addEventListener('sg-trade-symbol', (event) => {
            detail = (event as CustomEvent).detail;
        });
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(detail).toEqual({ symbol: HOLDING.symbol });
        el.remove();
    });

    it('sg-holdings-table header buttons report their sort state', async () => {
        const el = mount<SgHoldingsTable>('sg-holdings-table', { holdings: [HOLDING] });
        await tick();
        const first = el.shadowRoot?.querySelector('th');
        expect(first?.getAttribute('aria-sort')).toBe('none');

        first?.querySelector('button')?.click();
        await tick();
        expect(first?.getAttribute('aria-sort')).toBe('ascending');
        el.remove();
    });

    it('sg-holdings-table renders and re-renders rows from the holdings property', async () => {
        const el = mount<SgHoldingsTable>('sg-holdings-table', { holdings: [HOLDING] });
        await tick();
        expect(el.shadowRoot?.textContent).toContain('AAPL');
        expect(el.shadowRoot?.textContent).toContain('10');

        el.holdings = [{ ...HOLDING, symbol: 'MSFT' }];
        await tick();
        expect(el.shadowRoot?.textContent).toContain('MSFT');
        expect(el.shadowRoot?.textContent).not.toContain('Apple Inc.');
        el.remove();
    });

    it('sg-holdings-table sorts ascending, descending, then unsorted on header clicks', async () => {
        const msft = { ...HOLDING, symbol: 'MSFT', name: 'Microsoft Corp.', qty: 20 };
        const el = mount<SgHoldingsTable>('sg-holdings-table', { holdings: [msft, HOLDING] });
        await tick();
        const headers = [...(el.shadowRoot?.querySelectorAll<HTMLButtonElement>('th > button') ?? [])];
        const firstSymbols = () =>
            [...(el.shadowRoot?.querySelectorAll('tbody tr') ?? [])].map((row) =>
                row.querySelector('td')?.textContent.trim(),
            );
        expect(firstSymbols()).toEqual(['MSFT', 'AAPL']);

        headers[0]!.click();
        await tick();
        expect(firstSymbols()).toEqual(['AAPL', 'MSFT']);
        expect(headers[0]!.textContent).toContain('▲');

        headers[1]!.click();
        await tick();
        expect(firstSymbols()).toEqual(['AAPL', 'MSFT']);

        headers[1]!.click();
        await tick();
        expect(firstSymbols()).toEqual(['MSFT', 'AAPL']);
        expect(headers[1]!.textContent).toContain('▼');

        headers[1]!.click();
        await tick();
        expect(firstSymbols()).toEqual(['MSFT', 'AAPL']);
        expect(headers[1]!.textContent).not.toContain('▼');
        expect(headers[1]!.textContent).not.toContain('▲');
        el.remove();
    });

    it('sg-holdings-table emits sg-trade-symbol on row click', async () => {
        const el = mount<SgHoldingsTable>('sg-holdings-table', { holdings: [HOLDING] });
        await tick();
        let detail: unknown;
        el.addEventListener('sg-trade-symbol', (event) => {
            detail = (event as CustomEvent).detail;
        });
        const row = el.shadowRoot?.querySelector('tbody tr');
        expect(row).not.toBeNull();
        row?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
        expect(detail).toEqual({ symbol: 'AAPL' });
        el.remove();
    });

    it('sg-trades-table renders and reacts to trades', async () => {
        const el = mount<SgTradesTable>('sg-trades-table', { trades: [TRADE] });
        await tick();
        expect(el.shadowRoot?.textContent).toContain('AAPL');
        expect(el.shadowRoot?.textContent).toContain('backdated');

        el.trades = [{ ...TRADE, symbol: 'MSFT', side: 'sell' }];
        await tick();
        expect(el.shadowRoot?.textContent).toContain('MSFT');
        expect(el.shadowRoot?.textContent).toContain('sell');
        el.remove();
    });

    it('sg-orders-table renders, reacts, and emits cancel', async () => {
        const el = mount<SgOrdersTable>('sg-orders-table', { orders: [ORDER] });
        await tick();
        expect(el.shadowRoot?.textContent).toContain('pending');
        let detail: unknown;
        el.addEventListener('sg-order-cancel', (event) => {
            detail = (event as CustomEvent).detail;
        });
        const cancel = el.shadowRoot?.querySelector('button');
        expect(cancel).not.toBeNull();
        cancel?.click();
        expect(detail).toEqual({ id: ORDER.id });

        el.orders = [{ ...ORDER, symbol: 'MSFT', status: 'filled', tradeId: 7 }];
        await tick();
        expect(el.shadowRoot?.textContent).toContain('MSFT');
        expect(el.shadowRoot?.querySelector('button')).toBeNull();
        el.remove();
    });

    it('sg-settings-form renders and reacts to config changes', async () => {
        const el = mount<SgSettingsForm>('sg-settings-form', {
            config: {
                startingCashCents: 123_400,
                startDate: Date.parse('2024-01-01'),
                provider: 'yahoo',
                quoteDelayMinutes: 15,
                commissionCentsPerTrade: 0,
            },
        });
        await tick();
        const cash = el.shadowRoot?.querySelector<HTMLInputElement>('#cash');
        expect(cash?.value).toBe('1234');
        expect(el.shadowRoot?.querySelector<HTMLInputElement>('#quoteDelay')?.value).toBe('15');
        expect(el.shadowRoot?.querySelector<HTMLInputElement>('#commission')?.value).toBe('0');
        expect(el.shadowRoot?.textContent).toContain('Starting cash');

        el.config = {
            startingCashCents: 999_00,
            startDate: Date.parse('2024-01-01'),
            provider: 'yahoo',
            quoteDelayMinutes: 15,
            commissionCentsPerTrade: 0,
        };
        await tick();
        const updated = el.shadowRoot?.querySelector<HTMLInputElement>('#cash');
        expect(updated?.value).toBe('999');
        el.remove();
    });

    it('sg-portfolio-chart renders a chart and pushes updated points to the series', async () => {
        const el = mount<SgPortfolioChart>('sg-portfolio-chart', {
            points: [{ time: Date.parse('2024-01-01'), value: 100 }],
        });
        await tick();
        expect(el.shadowRoot?.querySelector('.chart')).not.toBeNull();
        expect(setDataSpy).toHaveBeenCalled();

        setDataSpy.mockClear();
        el.points = [
            { time: Date.parse('2024-01-01'), value: 100 },
            { time: Date.parse('2024-01-02'), value: 200 },
        ];
        await tick();
        const calls = setDataSpy.mock.calls.map((c) => c[0] as Array<{ value: number }>);
        const pointsCall = calls.find((c) => c.length === 2);
        expect(pointsCall).toBeDefined();
        expect(pointsCall?.[1]?.value).toBe(POINTS_VALUE);
        el.remove();
    });

    it('sg-trade-form shows the calendar only after Choose date/time is checked', async () => {
        const el = mount<SgTradeForm>('sg-trade-form', { cashCents: 100_000, quote: QUOTE });
        await tick();
        const box = el.shadowRoot?.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
        expect(box).not.toBeNull();
        expect(box!.checked).toBe(false);
        box!.checked = true;
        box!.dispatchEvent(new Event('change', { bubbles: true }));
        await tick();
        expect(el.shadowRoot?.querySelector('input[type="datetime-local"]')).not.toBeNull();
        el.remove();
    });

    it('sg-trade-form Max sizes buy to affordable qty', async () => {
        const { maxAffordableQty } = await import('../../lib/market/max-qty');
        const el = mount<SgTradeForm>('sg-trade-form', {
            cashCents: 1_000_000,
            quote: QUOTE,
            commissionCents: 0,
            symbol: 'AAPL',
        });
        await tick();
        const maxBtn = el.shadowRoot?.querySelector('button.max') as HTMLButtonElement | null;
        expect(maxBtn).not.toBeNull();
        expect(maxBtn!.textContent).toContain('Max');
        maxBtn!.click();
        await tick();
        const input = el.shadowRoot?.querySelector('.shares-row input') as HTMLInputElement | null;
        expect(input!.value).toBe(String(maxAffordableQty(AFFORDABLE_CASH_CENTS, SHARE_PRICE_CENTS, 0)));
        el.remove();
    });

    it('sg-trade-form Max sizes sell to held qty', async () => {
        const el = mount<SgTradeForm>('sg-trade-form', {
            cashCents: 1_000_000,
            quote: QUOTE,
            commissionCents: 0,
            symbol: 'AAPL',
            holdings: [HOLDING],
        });
        await tick();
        const buttons = [...(el.shadowRoot?.querySelectorAll('button') ?? [])] as HTMLButtonElement[];
        const sellBtn = buttons.find((b) => b.textContent.trim() === 'Sell');
        expect(sellBtn).not.toBeUndefined();
        sellBtn!.click();
        await tick();
        const maxBtn = el.shadowRoot?.querySelector('button.max') as HTMLButtonElement | null;
        maxBtn!.click();
        await tick();
        const input = el.shadowRoot?.querySelector('.shares-row input') as HTMLInputElement | null;
        expect(input!.value).toBe('10');
        el.remove();
    });
});
