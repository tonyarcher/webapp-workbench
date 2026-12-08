import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_SETUP } from '../../local-game/state/game-types';
import { mulberry32 } from '../run/rng';
import { generateMatchup } from './generate-roster';
import { simulateGame } from './simulate-game';

const SIM_SEED = 21;
const ROSTER_SEED = 9;
const ON_COURT = 5;
const MIN_EVENTS = 20;
const ALT_SEED = 3;
const ALT_INNINGS = 2;
const POSSESSION_SEED = 99;

describe('simulateGame', () => {
    it('is deterministic for a seed', () => {
        const first = simulateGame(DEFAULT_GAME_SETUP, SIM_SEED);
        const second = simulateGame(DEFAULT_GAME_SETUP, SIM_SEED);
        expect(first.engine.score).toEqual(second.engine.score);
        expect(first.events).toEqual(second.events);
    });

    it('finishes with five on the floor', () => {
        const generated = generateMatchup(mulberry32(ROSTER_SEED));
        const result = simulateGame(
            {
                ...DEFAULT_GAME_SETUP,
                homeName: generated.home.teamName,
                awayName: generated.away.teamName,
                homeRoster: generated.home.roster,
                awayRoster: generated.away.roster,
                simRatings: { ...generated.home.ratings, ...generated.away.ratings },
            },
            POSSESSION_SEED,
        );
        expect(result.engine.over).toBe(true);
        expect(result.engine.home.onCourt).toHaveLength(ON_COURT);
        expect(result.engine.away.onCourt).toHaveLength(ON_COURT);
        expect(result.events.length).toBeGreaterThan(MIN_EVENTS);
    });

    it('winds down with period ends if the cap is tiny', () => {
        const result = simulateGame(DEFAULT_GAME_SETUP, ALT_SEED, ALT_INNINGS);
        expect(result.events.length).toBeGreaterThan(2);
        expect(result.events.some((event) => event.type === 'period_end')).toBe(true);
    });
});
