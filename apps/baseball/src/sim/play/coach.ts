import type { EngineGameState } from '../../local-game/rules/rule-engine';
import { chance } from '../run/rng';
import { runnerSpeed } from './matchup';
import type { SimMatchup } from '../game/types';

const POWER_HITTER_MIN = 70;
const CONTACT_HITTER_MIN = 60;
const BUNT_CONTACT_MAX = 55;
const BUNT_MINIMUM = 58;
const MAX_BALLS = 3;
const MAX_SACRIFICE_MARGIN = 3;
const STEAL_MIN_SPEED = 58;
const THIRD_BASE = 3;
const STEAL_TO_THIRD_MIN_SPEED = 72;
const STEAL_BASE_CHANCE = 0.07;
const STEAL_SPEED_SCALE = 0.006;
const TWO_OUT_STEAL_FACTOR = 0.45;
const THIRD_BASE_STEAL_FACTOR = 0.4;
const TWO_STRIKE_STEAL_FACTOR = 0.7;
const BUNT_BASE_CHANCE = 0.28;
const BUNT_RATING_CENTER = 50;
const BUNT_RATING_SCALE = 0.008;
const CONTACT_RATING_CENTER = 45;
const CONTACT_BUNT_PENALTY_SCALE = 0.004;

export type CoachIntent = { kind: 'swing' } | { kind: 'bunt' } | { kind: 'steal'; base: 2 | 3 | 4 };

export function decideIntent(engine: EngineGameState, matchup: SimMatchup, random: () => number): CoachIntent {
    const stealBase = stealDestination(engine);
    if (stealBase != null && shouldSteal(engine, matchup, stealBase, random)) {
        return { kind: 'steal', base: stealBase };
    }
    if (canSacrificeBunt(engine, matchup) && chance(random, buntChance(matchup))) {
        return { kind: 'bunt' };
    }
    return { kind: 'swing' };
}

export function stealDestination(engine: EngineGameState): 2 | 3 | 4 | null {
    if (engine.runners[0] && !engine.runners[1]) return 2;
    if (engine.runners[1] && !engine.runners[2]) return THIRD_BASE;
    return null;
}

export function canSacrificeBunt(engine: EngineGameState, matchup: SimMatchup): boolean {
    if (engine.outs !== 0) return false;
    if (engine.inning < Math.max(1, engine.totalInnings - 2)) return false;
    if (scoreMargin(engine) > 1) return false;
    if (engine.runners[2]) return false;
    if (!engine.runners[0]) return false;
    const { contact, bunt, power } = matchup.batter.ratings;
    if (power >= POWER_HITTER_MIN && contact >= CONTACT_HITTER_MIN) return false;
    return contact < BUNT_CONTACT_MAX || bunt >= BUNT_MINIMUM;
}

function shouldSteal(
    engine: EngineGameState,
    matchup: SimMatchup,
    destination: 2 | 3 | 4,
    random: () => number,
): boolean {
    if (engine.balls === MAX_BALLS && engine.strikes === 2) return false;
    if (scoreMargin(engine) > MAX_SACRIFICE_MARGIN) return false;
    const fromIndex = destination - 2;
    const speed = runnerSpeed(engine, matchup.offense, fromIndex);
    if (speed < STEAL_MIN_SPEED) return false;
    if (destination === THIRD_BASE && speed < STEAL_TO_THIRD_MIN_SPEED) return false;
    let probability = STEAL_BASE_CHANCE + (speed - STEAL_MIN_SPEED) * STEAL_SPEED_SCALE;
    if (engine.outs === 2) probability *= TWO_OUT_STEAL_FACTOR;
    if (destination === THIRD_BASE) probability *= THIRD_BASE_STEAL_FACTOR;
    if (engine.strikes === 2) probability *= TWO_STRIKE_STEAL_FACTOR;
    return chance(random, probability);
}

function buntChance(matchup: SimMatchup): number {
    const { bunt, contact } = matchup.batter.ratings;
    return clamp01(
        BUNT_BASE_CHANCE +
            (bunt - BUNT_RATING_CENTER) * BUNT_RATING_SCALE -
            (contact - CONTACT_RATING_CENTER) * CONTACT_BUNT_PENALTY_SCALE,
    );
}

export function scoreMargin(engine: EngineGameState): number {
    return Math.abs(engine.homeScore - engine.awayScore);
}

function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
}
