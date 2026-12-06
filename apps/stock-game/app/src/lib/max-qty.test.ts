import { describe, expect, it } from 'vitest';
import { maxAffordableQty, maxLongQty, maxShortQty } from './max-qty';

const CASH_CENTS = 1_000_000;
const PRICE_CENTS = 100;
const AFFORDABLE = 99;
const SMALL_CASH = 50;
const NEGATIVE_PRICE = -5;
const NEGATIVE_QTY = -3;
const SHORT_QTY_5 = 5;
const SHORT_QTY_3 = 3;

describe('max-qty', () => {
    it('floors with 0.5% fudge', () => {
        expect(maxAffordableQty(CASH_CENTS, PRICE_CENTS, 0)).toBe(AFFORDABLE);
    });
    it('accounts for commission', () => {
        expect(maxAffordableQty(CASH_CENTS, PRICE_CENTS, PRICE_CENTS)).toBe(AFFORDABLE);
    });
    it('returns 0 when cash too small', () => {
        expect(maxAffordableQty(SMALL_CASH, PRICE_CENTS, 0)).toBe(0);
    });
    it('returns 0 for non-positive price', () => {
        expect(maxAffordableQty(CASH_CENTS, 0, 0)).toBe(0);
        expect(maxAffordableQty(CASH_CENTS, NEGATIVE_PRICE, 0)).toBe(0);
    });
    it('maxLongQty', () => {
        expect(maxLongQty(10)).toBe(10);
        expect(maxLongQty(NEGATIVE_QTY)).toBe(0);
    });
    it('maxShortQty', () => {
        expect(maxShortQty(NEGATIVE_PRICE)).toBe(SHORT_QTY_5);
        expect(maxShortQty(SHORT_QTY_3)).toBe(0);
    });
});
