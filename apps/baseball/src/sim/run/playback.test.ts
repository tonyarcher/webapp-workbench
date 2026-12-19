import { describe, expect, it } from 'vitest';
import { delayForPlay, SPEED_OPTIONS } from './playback';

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
});
