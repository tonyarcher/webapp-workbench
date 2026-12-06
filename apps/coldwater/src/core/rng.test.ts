import { describe, expect, it } from 'vitest';
import { randomAt, randomIndex, shuffle } from './rng';

const RANDOM_AT_SEED = 1234;
const RANDOM_AT_INDEX = 7;
const RANDOM_AT_OTHER_INDEX = 8;
const SHUFFLE_STEPS = 50;
const NEGATIVE_INDEX = -3;
const OVERFLOW_INDEX = 4;
const SHUFFLE_SEED = 9;

describe('seeded random', () => {
    it('returns the same value for the same seed and step', () => {
        expect(randomAt(RANDOM_AT_SEED, RANDOM_AT_INDEX)).toBe(randomAt(RANDOM_AT_SEED, RANDOM_AT_INDEX));
        expect(randomAt(RANDOM_AT_SEED, RANDOM_AT_INDEX)).not.toBe(randomAt(RANDOM_AT_SEED, RANDOM_AT_OTHER_INDEX));
    });

    it('stays in the unit interval', () => {
        for (let step = 0; step < SHUFFLE_STEPS; step += 1) {
            const value = randomAt(0, step);
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(1);
        }
    });

    it('handles empty and single-item selections', () => {
        expect(randomIndex(1, 2, 0)).toBe(0);
        expect(randomIndex(1, 2, NEGATIVE_INDEX)).toBe(0);
        expect(randomIndex(1, 2, 1)).toBe(0);
        expect(randomIndex(1, 2, OVERFLOW_INDEX)).toBeGreaterThanOrEqual(0);
        expect(randomIndex(1, 2, OVERFLOW_INDEX)).toBeLessThan(OVERFLOW_INDEX);
    });

    it('shuffles without losing or duplicating items', () => {
        const items = ['a', 'b', 'c', 'd', 'e'];
        const shuffled = shuffle(items, 0);
        expect(shuffled).toHaveLength(items.length);
        expect([...shuffled].sort()).toEqual([...items].sort());
        expect(shuffled).not.toEqual(items);
        expect(shuffle(items, 0)).toEqual(shuffled);
        expect(shuffle([], SHUFFLE_SEED)).toEqual([]);
        expect(shuffle(['only'], SHUFFLE_SEED)).toEqual(['only']);
    });
});
