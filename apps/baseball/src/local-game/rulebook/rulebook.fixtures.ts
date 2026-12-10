// Event-type fixture for rulebook.test.ts, split out to keep the test under
// the 500-line ceiling.
import type { ScoringEventType } from '../rules/rule-engine';

/** mulberry32 — deterministic PRNG so the suite is reproducible. */
export function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + MULBERRY32_ADDEND) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / UINT32_MODULUS;
    };
}

const UINT32_MODULUS = 4294967296;
const MULBERRY32_ADDEND = 0x6d2b79f5;

export const AT_BAT_EVENT_TYPES: ScoringEventType[] = [
    'STRIKEOUT',
    'WALK',
    'HIT_BY_PITCH',
    'SINGLE',
    'DOUBLE',
    'TRIPLE',
    'HOME_RUN',
    'GROUNDOUT',
    'FLYOUT',
    'LINE_OUT',
    'POP_OUT',
    'SACRIFICE_FLY',
    'ERROR',
    'FIELDER_CHOICE',
];
