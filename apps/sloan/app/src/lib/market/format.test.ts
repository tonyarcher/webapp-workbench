import { describe, expect, it } from 'vitest';
import { fmtDate, fmtDateTime, fmtMoney, fmtMoneySigned, fmtNumber, fmtPct, fmtPrice } from './format';

const FIFTY_DOLLARS_CENTS = 5_000;
const TWO_FIFTY_CENTS = 2_500;
const ONE_HALF_PCT = 1.5;
const SMALL_PCT = 0.126;
const WHOLE_PCT = 12;
const PRICE_FRACTION = 234.5;
const PRICE_WHOLE = 234;
const PRICE_TINY = 0.005;
const BIG_NUMBER = 1234567;
const MONEY_CENTS = 123_456;

describe('fmtMoney', () => {
    it('renders dollars from integer cents', () => {
        expect(fmtMoney(MONEY_CENTS)).toContain('1,234.56');
        expect(fmtMoney(0)).toContain('0.00');
        expect(fmtMoney(-TWO_FIFTY_CENTS)).toContain('25.00');
    });
});

describe('fmtMoneySigned', () => {
    it('marks a gain with a plus', () => {
        expect(fmtMoneySigned(FIFTY_DOLLARS_CENTS)).toMatch(/^\+\$?/);
        expect(fmtMoneySigned(FIFTY_DOLLARS_CENTS)).toContain('50.00');
    });

    it('marks a loss with a minus, and shows the magnitude', () => {
        expect(fmtMoneySigned(-FIFTY_DOLLARS_CENTS)).toMatch(/^-/);
        expect(fmtMoneySigned(-FIFTY_DOLLARS_CENTS)).toContain('50.00');
        expect(fmtMoneySigned(-FIFTY_DOLLARS_CENTS)).not.toContain('-50.00');
    });

    it('carries no sign at all for zero', () => {
        expect(fmtMoneySigned(0)).not.toMatch(/^[+-]/);
        expect(fmtMoneySigned(0)).toContain('0.00');
    });
});

describe('fmtPct', () => {
    it('marks a gain with a plus and a loss with nothing', () => {
        expect(fmtPct(ONE_HALF_PCT)).toBe('+1.50%');
        expect(fmtPct(-ONE_HALF_PCT)).toBe('-1.50%');
        expect(fmtPct(0)).toBe('0.00%');
    });

    it('rounds to two places', () => {
        expect(fmtPct(SMALL_PCT)).toBe('+0.13%');
        expect(fmtPct(WHOLE_PCT)).toBe('+12.00%');
    });
});

describe('fmtPrice', () => {
    it('always shows two decimal places', () => {
        expect(fmtPrice(PRICE_FRACTION)).toBe('$234.50');
        expect(fmtPrice(PRICE_WHOLE)).toBe('$234.00');
        expect(fmtPrice(PRICE_TINY)).toBe('$0.01');
    });
});

describe('fmtNumber', () => {
    it('groups thousands', () => {
        expect(fmtNumber(BIG_NUMBER)).toContain('1,234,567');
        expect(fmtNumber(0)).toBe('0');
    });
});

describe('dates', () => {
    const ms = Date.parse('2024-01-02T14:30:00Z');

    it('names the day', () => {
        const text = fmtDate(ms);
        expect(text).toContain('2024');
        expect(text).toContain('2');
    });

    it('adds the time of day', () => {
        const text = fmtDateTime(ms);
        expect(text).toContain('2024');
        expect(text).toMatch(/\d{1,2}:\d{2}/);
    });
});
