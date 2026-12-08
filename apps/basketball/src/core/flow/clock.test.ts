import { describe, expect, it } from 'vitest';
import {
    applyStamp,
    elapsedSeconds,
    formatClock,
    formatShotClock,
    isValidStamp,
    parseClock,
    parseShotClock,
    stampFromClock,
    stepSeconds,
} from './clock';
import type { ClockState } from '../types';

const CLOCK_5_S = 5;
const LOSS_10_S = -10;
const LOSS_1_S = -1;
const CLOCK_10_S = 10;
const REMAINING_9_S = 9;

const PERIOD_S = 720;
const SIXTY_FIVE_S = 65;
const SHOT_24_4_S = 24.4;
const SHOT_14_S = 14;
const CLOCK_710_S = 710;
const GAIN_20_S = 20;
const REMAINING_80_S = 80;
const START_100_S = 100;

const CLOCK: ClockState = {
    period: 1,
    gameClockSeconds: 720,
    shotClockSeconds: 24,
    running: false,
};

describe('formatClock / parseClock', () => {
    it('round-trips mm:ss', () => {
        expect(formatClock(PERIOD_S)).toBe('12:00');
        expect(formatClock(SIXTY_FIVE_S)).toBe('1:05');
        expect(parseClock('12:00')).toBe(PERIOD_S);
        expect(parseClock('nope')).toBeNull();
        expect(parseClock('1:60')).toBeNull();
    });
});

describe('shot clock', () => {
    it('formats and parses whole seconds', () => {
        expect(formatShotClock(SHOT_24_4_S)).toBe('24');
        expect(parseShotClock('14')).toBe(SHOT_14_S);
        expect(parseShotClock('')).toBeNull();
        expect(parseShotClock('24.5')).toBeNull();
    });
});

describe('stepSeconds', () => {
    it('clamps to the period length', () => {
        expect(stepSeconds(CLOCK_5_S, LOSS_10_S, PERIOD_S)).toBe(0);
        expect(stepSeconds(CLOCK_710_S, GAIN_20_S, PERIOD_S)).toBe(PERIOD_S);
        expect(stepSeconds(CLOCK_10_S, LOSS_1_S, PERIOD_S)).toBe(REMAINING_9_S);
    });
});

describe('stamps', () => {
    it('copies clock fields and rejects junk', () => {
        expect(stampFromClock(CLOCK)).toEqual({
            period: 1,
            gameClockSeconds: 720,
            shotClockSeconds: 24,
        });
        expect(isValidStamp({ period: 0, gameClockSeconds: 1, shotClockSeconds: 1 })).toBe(false);
        expect(isValidStamp({ period: 1, gameClockSeconds: -1, shotClockSeconds: 1 })).toBe(false);
        const next = applyStamp(CLOCK, { period: 2, gameClockSeconds: 60, shotClockSeconds: 14 }, true);
        expect(next.running).toBe(true);
        expect(next.period).toBe(2);
    });

    it('elapsed time uses the countdown', () => {
        const start = { period: 1, gameClockSeconds: 100, shotClockSeconds: 24 };
        expect(elapsedSeconds(start, { ...start, gameClockSeconds: REMAINING_80_S })).toBe(GAIN_20_S);
        expect(elapsedSeconds(start, { period: 2, gameClockSeconds: PERIOD_S, shotClockSeconds: 24 })).toBe(
            START_100_S,
        );
    });
});
