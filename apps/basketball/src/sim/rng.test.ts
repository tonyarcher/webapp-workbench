import { describe, expect, it } from 'vitest';
import { between, chance, clamp, mixSeed, mulberry32, pickIndex } from './rng';

const CLAMP_VALUE = 3;
const CLAMP_MAX = 2;
const RNG_SEED = 5;
const CHANCE_P = 0.5;

describe('rng', () => {
    it('is deterministic', () => {
        expect(mulberry32(1)()).toBe(mulberry32(1)());
        expect(mixSeed(1, 2)).toBe(mixSeed(1, 2));
        expect(clamp(CLAMP_VALUE, 0, CLAMP_MAX)).toBe(2);
        expect(clamp(-1, 0, 2)).toBe(0);
        const random = mulberry32(RNG_SEED);
        expect(pickIndex(random, 0)).toBe(0);
        expect(between(random, 2, 2)).toBe(2);
        expect(typeof chance(random, CHANCE_P)).toBe('boolean');
    });
});
