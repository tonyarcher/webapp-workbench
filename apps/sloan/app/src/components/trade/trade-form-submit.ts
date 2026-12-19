import type { FillPriceSource, OrderType, PlaceOrderRequest, PlaceTradeRequest, Side, Tif } from '@sloan/shared';

const MAX_SYMBOL_LENGTH = 16;

export type SubmitDetail =
    { mode: 'backdated'; data: PlaceTradeRequest } | { mode: 'scheduled'; data: PlaceOrderRequest };

export function isCryptoSymbol(symbol: string): boolean {
    return symbol.trim().toUpperCase().endsWith('-USD');
}

export function getValidatedSymbol(typedSymbol: string): { symbol?: string; error?: string } {
    const symbol = typedSymbol.trim().toUpperCase();
    if (!symbol) return { error: 'Enter a symbol' };
    return { symbol };
}

export function getValidatedQty(qty: number): { qty?: number; error?: string } {
    if (!Number.isInteger(qty) || qty <= 0) return { error: 'Enter a positive whole number of shares' };
    return { qty };
}

export function getValidatedTime(when: string): { ms?: number; error?: string } {
    const ms = Date.parse(when);
    if (Number.isNaN(ms)) return { error: 'Enter a valid date and time' };
    return { ms };
}

function isValidPrice(value: number | undefined): boolean {
    return value === undefined || value > 0;
}

function hasValidOrderPrices(
    orderType: OrderType,
    limitPrice: number | undefined,
    stopPrice: number | undefined,
): boolean {
    if (!isValidPrice(limitPrice) || !isValidPrice(stopPrice)) return false;
    const needsLimit = orderType === 'limit' || orderType === 'stopLimit';
    const needsStop = orderType === 'stop' || orderType === 'stopLimit';
    if (needsLimit && limitPrice === undefined) return false;
    if (needsStop && stopPrice === undefined) return false;
    return true;
}

function hasValidSymbol(symbol: unknown): boolean {
    return typeof symbol === 'string' && symbol.length > 0 && symbol.length <= MAX_SYMBOL_LENGTH;
}

export function buildBackdatedPayload(
    symbol: string,
    side: Side,
    qty: number,
    at: number,
    orderType: OrderType,
    limitPrice: number | undefined,
    stopPrice: number | undefined,
): Record<string, unknown> {
    const payload: Record<string, unknown> = { symbol, side, qty, at, orderType };
    if (limitPrice !== undefined) payload['limitPrice'] = limitPrice;
    if (stopPrice !== undefined) payload['stopPrice'] = stopPrice;
    return payload;
}

export function isValidTradePayload(payload: Record<string, unknown>): boolean {
    if (!hasValidSymbol(payload['symbol'])) return false;
    if (typeof payload['qty'] !== 'number' || !Number.isInteger(payload['qty']) || payload['qty'] <= 0) return false;
    if (typeof payload['at'] !== 'number' || !Number.isInteger(payload['at'])) return false;
    return hasValidOrderPrices(
        payload['orderType'] as OrderType,
        payload['limitPrice'] as number | undefined,
        payload['stopPrice'] as number | undefined,
    );
}

export function buildScheduledPayload(
    symbol: string,
    side: Side,
    qty: number,
    orderType: OrderType,
    tif: Tif,
    fillPriceSource: FillPriceSource,
    executeAt: number | undefined,
    limitPrice: number | undefined,
    stopPrice: number | undefined,
): Record<string, unknown> {
    const payload: Record<string, unknown> = { symbol, side, qty, orderType, tif, fillPriceSource };
    if (executeAt !== undefined) payload['executeAt'] = executeAt;
    if (limitPrice !== undefined) payload['limitPrice'] = limitPrice;
    if (stopPrice !== undefined) payload['stopPrice'] = stopPrice;
    return payload;
}

export function isValidOrderPayload(payload: Record<string, unknown>): boolean {
    if (!hasValidSymbol(payload['symbol'])) return false;
    if (typeof payload['qty'] !== 'number' || !Number.isInteger(payload['qty']) || payload['qty'] <= 0) return false;
    const executeAt = payload['executeAt'] as number | undefined;
    if (executeAt !== undefined && !Number.isInteger(executeAt)) return false;
    return hasValidOrderPrices(
        payload['orderType'] as OrderType,
        payload['limitPrice'] as number | undefined,
        payload['stopPrice'] as number | undefined,
    );
}
