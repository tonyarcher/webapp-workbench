import { describe, expect, it } from 'vitest';
import { createGame, reduce } from '../../core/index.js';
import { DEFAULT_GAME_SETUP } from '../../local-game/state/game-types';
import { nextEvent, rngForEngine } from './resolve-play';

const EVENTS = 40;
const RNG_SEED = 7;

describe('nextEvent', () => {
    it('ends the period when the clock is out', () => {
        const game = createGame(DEFAULT_GAME_SETUP);
        const expired = { ...game, clock: { ...game.clock, gameClockSeconds: 0 } };
        expect(nextEvent(expired, () => 0).type).toBe('period_end');
    });

    it('emits a legal event on a live clock', () => {
        let engine = createGame(DEFAULT_GAME_SETUP);
        for (let i = 0; i < EVENTS; i += 1) {
            const event = nextEvent(engine, rngForEngine(RNG_SEED, engine, i));
            expect(event.type).toBeTruthy();
            engine = reduce(engine, event);
        }
        expect(engine.shots.length + engine.clock.period).toBeGreaterThan(1);
    });
});
