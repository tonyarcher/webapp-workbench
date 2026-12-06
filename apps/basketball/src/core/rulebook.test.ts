import { describe, expect, it } from 'vitest';
import {
    NBA,
    NCAA,
    NFHS,
    RULEBOOKS,
    WNBA,
    bonusKind,
    getRulebook,
    isHalfTime,
    oppositeTeam,
    periodLabel,
} from './rulebook';

const REGULATION_PERIODS = 4;
const FIRST_OT_PERIOD = 5;
const DOUBLE_OT_PERIOD = 6;
const BONUS_FOULS = 4;
const DOUBLE_BONUS_FOULS = 5;
const NCAA_BONUS_FOULS = 6;
const NCAA_DOUBLE_BONUS = 7;
const NFHS_BONUS_FOULS = 7;
const NFHS_COURT_LENGTH_FT = 84;
const NBA_PERIOD_S = 720;
const WNBA_PERIOD_S = 600;
const NBA_OREB_SHOT_S = 14;
const NCAA_OREB_SHOT_S = 20;

describe('rulebooks', () => {
    it('exposes four levels', () => {
        expect(Object.keys(RULEBOOKS)).toEqual(['nfhs', 'ncaa', 'nba', 'wnba']);
        expect(getRulebook('nba')).toBe(NBA);
        expect(NFHS.court.length).toBe(NFHS_COURT_LENGTH_FT);
        expect(NCAA.regulationPeriods).toBe(2);
        expect(NBA.periodLengthSeconds).toBe(NBA_PERIOD_S);
        expect(WNBA.periodLengthSeconds).toBe(WNBA_PERIOD_S);
        expect(NBA.shotClockOrebSeconds).toBe(NBA_OREB_SHOT_S);
        expect(NCAA.shotClockOrebSeconds).toBe(NCAA_OREB_SHOT_S);
    });

    it('labels periods and halves', () => {
        expect(periodLabel(1, REGULATION_PERIODS)).toBe('Q1');
        expect(periodLabel(1, 2)).toBe('1st');
        expect(periodLabel(2, 2)).toBe('2nd');
        expect(periodLabel(FIRST_OT_PERIOD, REGULATION_PERIODS)).toBe('OT');
        expect(periodLabel(DOUBLE_OT_PERIOD, REGULATION_PERIODS)).toBe('2OT');
        expect(isHalfTime(2, REGULATION_PERIODS)).toBe(true);
        expect(isHalfTime(1, 2)).toBe(true);
        expect(isHalfTime(1, REGULATION_PERIODS)).toBe(false);
        expect(oppositeTeam('home')).toBe('away');
        expect(oppositeTeam('away')).toBe('home');
    });

    it('computes bonus from team fouls', () => {
        expect(bonusKind(NBA, BONUS_FOULS)).toBe('none');
        expect(bonusKind(NBA, DOUBLE_BONUS_FOULS)).toBe('double');
        expect(bonusKind(NCAA, NCAA_BONUS_FOULS)).toBe('none');
        expect(bonusKind(NCAA, NCAA_DOUBLE_BONUS)).toBe('one-and-one');
        expect(bonusKind(NCAA, 10)).toBe('double');
        expect(bonusKind(NFHS, NFHS_BONUS_FOULS)).toBe('one-and-one');
    });
});
