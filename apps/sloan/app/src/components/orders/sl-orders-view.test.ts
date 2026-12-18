// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api/auth', () => ({
    getAccessToken: vi.fn(async () => 'test-token' as string | null),
    refreshTokens: vi.fn(async () => null as string | null),
}));

import './sl-orders-view';
import type { SlOrdersView } from './sl-orders-view';
import { getQueryClient } from '../../lib/api/queryClient';

const FUTURE_EXECUTE_MS = 60_000;
const FLUSH_TICKS = 8;
const SERVER_ERROR_STATUS = 500;
const ONE_SECOND_MS = 1000;
const PAST_EXECUTE_MS = 30_100;
const REFRESH_INTERVAL_MS = 30_000;
const FIVE_SECONDS_MS = 5_000;

const ORDER = {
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

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function settled(): Promise<void> {
    for (let i = 0; i < FLUSH_TICKS; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function rowSymbols(el: SlOrdersView): Array<string | null | undefined> {
    const table = el.shadowRoot?.querySelector('sl-orders-table');
    return [...(table?.shadowRoot?.querySelectorAll('tbody tr') ?? [])].map((row) =>
        row.querySelector('td:nth-child(2)')?.textContent.trim(),
    );
}

function cancelButton(el: SlOrdersView): HTMLButtonElement | null {
    return el.shadowRoot?.querySelector('sl-orders-table')?.shadowRoot?.querySelector('button') ?? null;
}

describe('sl-orders-view', () => {
    beforeEach(() => {
        getQueryClient().clear();
        vi.unstubAllGlobals();
    });

    it('loads orders and refreshes the table after cancel', async () => {
        let cancelled = false;
        const calls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init?: RequestInit) => {
                calls.push(`${init?.method ?? 'GET'} ${url}`);
                if (init?.method === 'POST') {
                    cancelled = true;
                    return jsonResponse({ ok: true });
                }
                return jsonResponse([cancelled ? { ...ORDER, status: 'filled', tradeId: 7 } : ORDER]);
            }),
        );
        const el = document.createElement('sl-orders-view') as SlOrdersView;
        document.body.appendChild(el);
        await settled();
        expect(rowSymbols(el)).toEqual(['AAPL']);
        expect(cancelButton(el)).not.toBeNull();

        cancelButton(el)?.click();
        await settled();
        expect(calls.some((c) => c.startsWith('POST') && c.includes('/orders/1/cancel'))).toBe(true);
        expect(rowSymbols(el)).toEqual(['AAPL']);
        expect(cancelButton(el)).toBeNull();
        el.remove();
    });

    it('shows cancel errors and keeps the order', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (_url: string, init?: RequestInit) => {
                if (init?.method === 'POST') return jsonResponse({ error: 'boom' }, SERVER_ERROR_STATUS);
                return jsonResponse([ORDER]);
            }),
        );
        const el = document.createElement('sl-orders-view') as SlOrdersView;
        document.body.appendChild(el);
        await settled();
        cancelButton(el)?.click();
        await settled();
        expect(el.shadowRoot?.textContent).toContain('boom');
        expect(rowSymbols(el)).toEqual(['AAPL']);
        expect(cancelButton(el)).not.toBeNull();
        el.remove();
    });

    it('tick refreshes the list even with a fresh cache', async () => {
        const gets: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                await new Promise((resolve) => setTimeout(resolve, ONE_SECOND_MS));
                gets.push(url);
                return jsonResponse([ORDER]);
            }),
        );
        vi.useFakeTimers();
        let el: SlOrdersView | null = null;
        try {
            el = document.createElement('sl-orders-view') as SlOrdersView;
            document.body.appendChild(el);
            await vi.advanceTimersByTimeAsync(ONE_SECOND_MS);
            expect(gets.length).toBe(1);
            await vi.advanceTimersByTimeAsync(PAST_EXECUTE_MS);
            expect(gets.length).toBe(2);
        } finally {
            el?.remove();
            vi.useRealTimers();
        }
    });

    it('clears its poll timer on disconnect', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => jsonResponse([ORDER])),
        );
        const setSpy = vi.spyOn(window, 'setInterval');
        const clearSpy = vi.spyOn(window, 'clearInterval');
        try {
            const el = document.createElement('sl-orders-view') as SlOrdersView;
            document.body.appendChild(el);
            await settled();
            expect(setSpy).toHaveBeenCalledTimes(1);
            expect(setSpy).toHaveBeenCalledWith(expect.any(Function), REFRESH_INTERVAL_MS);
            el.remove();
            expect(clearSpy).toHaveBeenCalledWith(setSpy.mock.results[0]?.value);
        } finally {
            setSpy.mockRestore();
            clearSpy.mockRestore();
        }
    });

    it('shows the message from a failed load', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(JSON.stringify({ error: 'orders unavailable' }), { status: 500 })),
        );
        vi.useFakeTimers();
        let el: SlOrdersView | null = null;
        try {
            el = document.createElement('sl-orders-view') as SlOrdersView;
            document.body.appendChild(el);
            // The query client retries once with a backoff, so let it run out.
            await vi.advanceTimersByTimeAsync(FIVE_SECONDS_MS);
            expect(el.error).toBe('orders unavailable');
        } finally {
            el?.remove();
            vi.useRealTimers();
        }
    });

    it('stringifies a rejection that is not an Error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                throw 'plain string failure';
            }),
        );
        vi.useFakeTimers();
        let el: SlOrdersView | null = null;
        try {
            el = document.createElement('sl-orders-view') as SlOrdersView;
            document.body.appendChild(el);
            await vi.advanceTimersByTimeAsync(FIVE_SECONDS_MS);
            expect(el.error).toBe('plain string failure');
        } finally {
            el?.remove();
            vi.useRealTimers();
        }
    });

    it('keeps a cancel failure visible and unlocks the table', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) =>
                url.includes('/cancel')
                    ? new Response(JSON.stringify({ error: 'too late' }), { status: 409 })
                    : jsonResponse([ORDER]),
            ),
        );
        const el = document.createElement('sl-orders-view') as SlOrdersView;
        document.body.appendChild(el);
        await settled();

        cancelButton(el)?.click();
        await settled();

        expect(el.error).toBe('too late');
        expect(el.busy).toBe(false);
        el.remove();
    });

    it('ignores a second cancel while one is already running', async () => {
        let cancels = 0;
        let releaseCancel: (() => void) | undefined;
        const cancelGate = new Promise<void>((resolve) => {
            releaseCancel = resolve;
        });
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                if (url.includes('/cancel')) {
                    cancels += 1;
                    await cancelGate;
                    return jsonResponse({ ok: true });
                }
                return jsonResponse([ORDER]);
            }),
        );
        const el = document.createElement('sl-orders-view') as SlOrdersView;
        document.body.appendChild(el);
        await settled();

        const button = cancelButton(el);
        button?.click();
        el.busy = true;
        button?.click();
        releaseCancel?.();
        await settled();

        expect(cancels).toBe(1);
        el.remove();
    });

    it('does not refresh while the tab is hidden', async () => {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        let gets = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                gets += 1;
                return jsonResponse([ORDER]);
            }),
        );
        const el = document.createElement('sl-orders-view') as SlOrdersView;
        document.body.appendChild(el);
        await settled();
        const afterLoad = gets;

        window.dispatchEvent(new Event('visibilitychange'));
        await settled();

        expect(gets).toBe(afterLoad);
        el.remove();
        hidden.mockRestore();
    });

    it('refreshes when the tab comes back to the foreground', async () => {
        let gets = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                gets += 1;
                return jsonResponse([ORDER]);
            }),
        );
        const el = document.createElement('sl-orders-view') as SlOrdersView;
        document.body.appendChild(el);
        await settled();
        const afterLoad = gets;

        window.dispatchEvent(new Event('visibilitychange'));
        await settled();

        expect(gets).toBeGreaterThan(afterLoad);
        el.remove();
    });
});
