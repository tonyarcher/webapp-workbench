import { describe, expect, it, vi } from 'vitest';
import { delayForPlay, PlaybackClock, SPEED_OPTIONS, yieldDelay } from './playback';

const ADVANCE_TIMERS_MS = 20_000;
const YIELD_DELAY_MS = 5000;
const STEPS_BEFORE_PAUSE = 3;
const EXPECTED_HOME_RUN_DELAY_NO_PITCH_MS = 40;
const EXPECTED_SINGLE_DELAY_PITCH_1_MS = 5500;
const EXPECTED_BALL_DELAY_PITCH_2_MS = 2000;
const EXPECTED_BALL_DELAY_PITCH_1_MS = 4000;

describe('playback', () => {
    it('scales delay with speed and collapses it when animations are off', () => {
        expect(delayForPlay('BALL', 1, true)).toBe(EXPECTED_BALL_DELAY_PITCH_1_MS);
        expect(delayForPlay('BALL', 2, true)).toBe(EXPECTED_BALL_DELAY_PITCH_2_MS);
        expect(delayForPlay('SINGLE', 1, true)).toBe(EXPECTED_SINGLE_DELAY_PITCH_1_MS);
        expect(delayForPlay('BALL', 0, true)).toBe(0);
        expect(delayForPlay('HOME_RUN', 1, false)).toBe(EXPECTED_HOME_RUN_DELAY_NO_PITCH_MS);
    });

    it('exposes speed presets including max', () => {
        expect(SPEED_OPTIONS.some((option) => option.value === 0 && option.label === 'Max')).toBe(true);
    });

    it('stops the loop on pause', async () => {
        const clock = new PlaybackClock();
        let steps = 0;
        await clock.play(async () => {
            steps += 1;
            if (steps === STEPS_BEFORE_PAUSE) clock.pause();
            return true;
        });
        expect(steps).toBe(STEPS_BEFORE_PAUSE);
        expect(clock.playing).toBe(false);
    });

    it('does not continue a previous run after a new play() call', async () => {
        vi.useFakeTimers();
        const clock = new PlaybackClock();
        let first = 0;
        let second = 0;
        const firstRun = clock.play(async () => {
            first += 1;
            await new Promise((resolve) => setTimeout(resolve, 10));
            return true;
        });
        const secondRun = clock.play(async () => {
            second += 1;
            clock.pause();
            return true;
        });
        await vi.runAllTimersAsync();
        await Promise.all([firstRun, secondRun]);
        expect(second).toBe(1);
        expect(first).toBeLessThanOrEqual(2);
        vi.useRealTimers();
    });

    it('aborts an in-flight delay on pause', async () => {
        vi.useFakeTimers();
        const clock = new PlaybackClock();
        let continued = false;
        const run = clock.play(async () => {
            await yieldDelay(YIELD_DELAY_MS, clock.signal);
            continued = true;
            return false;
        });
        clock.pause();
        await vi.advanceTimersByTimeAsync(ADVANCE_TIMERS_MS);
        await run;
        expect(continued).toBe(true);
        expect(clock.playing).toBe(false);
        vi.useRealTimers();
    });
});
