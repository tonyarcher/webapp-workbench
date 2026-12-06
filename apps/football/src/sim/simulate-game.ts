import { createGame, reduce } from '../core/index.js';
import type { GameSetup, GameState, ScoringEvent } from '../core/index.js';
import { nextEvent, rngForEngine } from './resolve-play';

const EVENT_SAFETY_BUFFER = 12;

const MAX_EVENTS = 450;

export function simulateGame(setup: GameSetup, seed: number): { engine: GameState; events: ScoringEvent[] } {
    let engine = createGame(setup);
    const events: ScoringEvent[] = [];
    while (!engine.over && events.length < MAX_EVENTS) {
        const event = nextEvent(engine, rngForEngine(seed, engine, events.length));
        engine = reduce(engine, event);
        events.push(event);
    }
    while (!engine.over && events.length < MAX_EVENTS + EVENT_SAFETY_BUFFER) {
        engine = reduce(engine, { type: 'period_end' });
        events.push({ type: 'period_end' });
    }
    return { engine, events };
}
