import { describe, expect, it } from 'vitest';
import { createGame, reduce } from '../core/index.js';
import { DEFAULT_GAME_SETUP } from '../local-game/game-types';
import { nextEvent, rngForEngine } from './resolve-play';
import { simulateGame } from './simulate-game';

const SIM_SEED = 21;
const SIM_SEED_7 = 7;
const SIM_SEED_99 = 99;
const SIM_SEED_404 = 404;
const RNG_SEED_3 = 3;
const MIN_FULL_GAME_EVENTS = 450;
const MIN_EVENTS = 20;

describe('simulateGame', () => {
    it('is deterministic for a seed', () => {
        const first = simulateGame(DEFAULT_GAME_SETUP, SIM_SEED);
        const second = simulateGame(DEFAULT_GAME_SETUP, SIM_SEED);
        expect(first.engine.score).toEqual(second.engine.score);
        expect(first.events.length).toBe(second.events.length);
    });

    it('finishes regulation for several seeds', () => {
        for (const seed of [1, SIM_SEED_7, SIM_SEED, SIM_SEED_99, SIM_SEED_404]) {
            const result = simulateGame(DEFAULT_GAME_SETUP, seed);
            expect(result.events.length).toBeGreaterThan(MIN_EVENTS);
            expect(result.engine.over || result.events.length >= MIN_FULL_GAME_EVENTS).toBe(true);
        }
    });

    it('opens with a kickoff when kickoff is pending', () => {
        const game = createGame(DEFAULT_GAME_SETUP);
        const event = nextEvent(game, rngForEngine(RNG_SEED_3, game, 0));
        expect(event.type).toBe('play');
        if (event.type === 'play') expect(event.input.family).toBe('kickoff');
        const next = reduce(game, event);
        expect(next.kickoffPending).toBe(false);
    });
});
