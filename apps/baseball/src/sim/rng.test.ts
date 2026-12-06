import { describe, expect, it } from 'vitest';
import { chance, clamp, mixSeed, mulberry32, pickItem } from './rng';

const CHANCE_THRESHOLD = 0.5;
const RNG_VALUE_ABOVE_THRESHOLD = 0.9;
const CLAMP_UPPER_BOUND = 5;
const MIX_SEED_VARIANT = 4;
const SEED_COMPONENT_C = 3;
const RNG_SEED = 42;

describe('rng', () => {
    it('returns a deterministic stream for a seed', () => {
        const a = mulberry32(RNG_SEED);
        const b = mulberry32(RNG_SEED);
        expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    });

    it('mixes seeds into a stable unsigned value', () => {
        expect(mixSeed(1, 2, SEED_COMPONENT_C)).toBe(mixSeed(1, 2, SEED_COMPONENT_C));
        expect(mixSeed(1, 2, SEED_COMPONENT_C)).not.toBe(mixSeed(1, 2, MIX_SEED_VARIANT));
    });

    it('clamps and picks from a list', () => {
        expect(clamp(10, 0, CLAMP_UPPER_BOUND)).toBe(CLAMP_UPPER_BOUND);
        expect(clamp(-2, 0, CLAMP_UPPER_BOUND)).toBe(0);
        expect(pickItem(() => 0, ['a', 'b'])).toBe('a');
        expect(chance(() => 0, CHANCE_THRESHOLD)).toBe(true);
        expect(chance(() => RNG_VALUE_ABOVE_THRESHOLD, CHANCE_THRESHOLD)).toBe(false);
    });
});
