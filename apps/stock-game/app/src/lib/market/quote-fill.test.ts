import { describe, expect, it } from 'vitest';
import { quoteFillPriceClient } from './quote-fill';

const PRICE = 100;
const BID = 99;
const ASK = 101;
const MID_ASK = 103;
const NEGATIVE = -5;

describe('quoteFillPriceClient', () => {
    const quote = { price: PRICE };

    it('uses the last trade when that is the requested source', () => {
        expect(quoteFillPriceClient({ price: PRICE, bid: BID, ask: ASK }, 'last')).toBe(PRICE);
    });

    it('uses the bid when one is usable', () => {
        expect(quoteFillPriceClient({ price: PRICE, bid: BID }, 'bid')).toBe(BID);
    });

    it('uses the ask when one is usable', () => {
        expect(quoteFillPriceClient({ price: PRICE, ask: ASK }, 'ask')).toBe(ASK);
    });

    it('averages a usable bid and ask for the mid', () => {
        expect(quoteFillPriceClient({ price: PRICE, bid: BID, ask: MID_ASK }, 'mid')).toBe(ASK);
    });

    it.each([
        ['missing', undefined],
        ['zero', 0],
        ['negative', NEGATIVE],
        ['not a number', Number.NaN],
        ['infinite', Number.POSITIVE_INFINITY],
    ])('falls back to the last price when the bid is %s', (_label, bid) => {
        expect(quoteFillPriceClient({ price: PRICE, bid: bid as number | undefined }, 'bid')).toBe(PRICE);
    });

    it.each([
        ['missing', undefined],
        ['zero', 0],
        ['negative', NEGATIVE],
        ['not a number', Number.NaN],
        ['infinite', Number.POSITIVE_INFINITY],
    ])('falls back to the last price when the ask is %s', (_label, ask) => {
        expect(quoteFillPriceClient({ price: PRICE, ask: ask as number | undefined }, 'ask')).toBe(PRICE);
    });

    it('does not average a mid from only one side', () => {
        expect(quoteFillPriceClient({ price: PRICE, bid: BID }, 'mid')).toBe(PRICE);
        expect(quoteFillPriceClient({ price: PRICE, ask: ASK }, 'mid')).toBe(PRICE);
    });

    it('does not average a mid from an unusable side', () => {
        expect(quoteFillPriceClient({ price: PRICE, bid: BID, ask: 0 }, 'mid')).toBe(PRICE);
        expect(quoteFillPriceClient({ price: PRICE, bid: 0, ask: ASK }, 'mid')).toBe(PRICE);
    });

    it('falls back to the last price when the mid has neither side', () => {
        expect(quoteFillPriceClient(quote, 'mid')).toBe(PRICE);
    });
});
