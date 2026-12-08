import type { EngineGameState } from '../../local-game/rules/rule-engine';
import { decideIntent } from './coach';
import { runnerSpeed } from './matchup';
import { chance, pickItem } from '../run/rng';
import { INFIELD_POS, inPlayPlay, pitchPlay, resolveInPlay, type PlayContext } from './resolve-in-play';
import type { PitchLocation, PitchType, ResolvedPlay, SimMatchup } from '../game/types';

const STOLEN_BASE_BASE_CHANCE = 0.52;
const SPEED_STEAL_CENTER = 50;
const SPEED_STEAL_SCALE = 0.006;
const BUNT_HIT_BASE_CHANCE = 0.08;
const BUNT_HIT_SCALE = 0.001;
const BUNT_STRIKEOUT_BASE_CHANCE = 0.12;
const BUNT_STRIKEOUT_SCALE = 0.0008;
const SAC_BUNT_BASE_CHANCE = 0.78;
const SAC_BUNT_SCALE = 0.002;
const WILD_PITCH_CHANCE = 0.012;
const HIT_BY_PITCH_CHANCE = 0.008;
const PLATOON_ADVANTAGE = 0.94;
const PLATOON_DISADVANTAGE = 1.06;
const CONTACT_IN_PLAY_BASE = 0.17;
const CONTACT_IN_PLAY_SCALE = 0.0014;
const BALL_BASE_CHANCE = 0.36;
const BALL_DISCIPLINE_SCALE = 0.0013;
const MAX_STRIKE_ZONE = 9;
const ZONE_GRID_COLUMNS = 3;
const CHASE_ZONE_TOP = 10;
const CHASE_ZONE_BOTTOM = 11;
const CHASE_ZONE_LEFT = 12;
const CHASE_ZONE_RIGHT = 13;
const FOUL_ON_SWING_CHANCE = 0.42;
const CHASE_BASE_CHANCE = 0.55;
const CHASE_DISCIPLINE_SCALE = 0.003;
const CHASE_FOUL_CHANCE = 0.45;
const STRIKE_CHANCE_MAX = 0.7;
const STRIKE_CHANCE_BASE = 0.3;
const STRIKE_CONTROL_SCALE = 0.004;
const STRIKE_ZONE_COUNT = 9;
const CHASE_ZONE_COUNT = 8;
const CHANCE_CEILING = 0.85;
const CHANCE_FLOOR = 0.05;

export function nextPlay(engine: EngineGameState, matchup: SimMatchup, random: () => number): ResolvedPlay {
    const intent = decideIntent(engine, matchup, random);
    if (intent.kind === 'steal') return resolveSteal(engine, matchup, intent.base, random);
    const context = playContext(matchup, choosePitch(matchup.pitcher, random), chooseZone(matchup.pitcher, random));
    if (intent.kind === 'bunt') return resolveBunt(engine, context, random);
    return resolvePitch(engine, matchup, context, random);
}

function resolveSteal(
    engine: EngineGameState,
    matchup: SimMatchup,
    base: 2 | 3 | 4,
    random: () => number,
): ResolvedPlay {
    const speed = runnerSpeed(engine, matchup.offense, base - 2);
    const type = chance(random, STOLEN_BASE_BASE_CHANCE + (speed - SPEED_STEAL_CENTER) * SPEED_STEAL_SCALE)
        ? 'STOLEN_BASE'
        : 'CAUGHT_STEALING';
    return { type, detail: { base, bats: matchup.batter.bats, throws: matchup.pitcher.throws } };
}

function resolveBunt(engine: EngineGameState, context: PlayContext, random: () => number): ResolvedPlay {
    const bunt = context.batter.ratings.bunt;
    if (chance(random, BUNT_HIT_BASE_CHANCE + bunt * BUNT_HIT_SCALE)) {
        return inPlayPlay('SINGLE', context, { location: 'Infield', fieldPos: 1 });
    }
    if (chance(random, BUNT_STRIKEOUT_BASE_CHANCE - bunt * BUNT_STRIKEOUT_SCALE)) {
        return pitchPlay('STRIKEOUT', context, { strikeKind: 'swinging' });
    }
    if (engine.outs < 2 && engine.runners[0] && chance(random, SAC_BUNT_BASE_CHANCE + bunt * SAC_BUNT_SCALE)) {
        return inPlayPlay('SACRIFICE_BUNT', context, pickItem(random, INFIELD_POS));
    }
    return inPlayPlay('GROUNDOUT', context, pickItem(random, INFIELD_POS));
}

function resolvePitch(
    engine: EngineGameState,
    matchup: SimMatchup,
    context: PlayContext,
    random: () => number,
): ResolvedPlay {
    const misc = resolveMiscAdvance(engine, context, random);
    if (misc) return misc;
    if (chance(random, inPlayChance(matchup))) return resolveInPlay(engine, matchup, context, random);
    return resolveTakenPitch(matchup, context, random);
}

function resolveMiscAdvance(engine: EngineGameState, context: PlayContext, random: () => number): ResolvedPlay | null {
    if (engine.runners.some(Boolean) && chance(random, WILD_PITCH_CHANCE)) {
        return pitchPlay(pickItem(random, ['WILD_PITCH', 'PASSED_BALL', 'BALK'] as const), context);
    }
    if (chance(random, HIT_BY_PITCH_CHANCE)) return pitchPlay('HIT_BY_PITCH', context);
    return null;
}

function inPlayChance(matchup: SimMatchup): number {
    const platoon = matchup.batter.bats === matchup.pitcher.throws ? PLATOON_ADVANTAGE : PLATOON_DISADVANTAGE;
    const contact = matchup.batter.ratings.contact * platoon;
    return clamp01(CONTACT_IN_PLAY_BASE + (contact - matchup.pitcher.ratings.stuff) * CONTACT_IN_PLAY_SCALE);
}

function resolveTakenPitch(matchup: SimMatchup, context: PlayContext, random: () => number): ResolvedPlay {
    const ballP = clamp01(
        BALL_BASE_CHANCE +
            (matchup.batter.ratings.discipline - matchup.pitcher.ratings.control) * BALL_DISCIPLINE_SCALE,
    );
    if (chance(random, ballP)) return pitchPlay('BALL', outsideContext(context));
    return resolveSwingOrLook(matchup, context, random);
}

/** A called ball is never painted inside the strike zone. */
function outsideContext(context: PlayContext): PlayContext {
    if (context.location.zone > MAX_STRIKE_ZONE) return context;
    return { ...context, location: { zone: outsideZone(context.location.zone) } };
}

function outsideZone(zone: number): number {
    const row = Math.floor((zone - 1) / ZONE_GRID_COLUMNS);
    const col = (zone - 1) % ZONE_GRID_COLUMNS;
    if (row === 0) return CHASE_ZONE_TOP;
    if (row === 2) return CHASE_ZONE_BOTTOM;
    return col === 2 ? CHASE_ZONE_RIGHT : CHASE_ZONE_LEFT;
}

function resolveSwingOrLook(matchup: SimMatchup, context: PlayContext, random: () => number): ResolvedPlay {
    const inZone = context.location.zone >= 1 && context.location.zone <= MAX_STRIKE_ZONE;
    const chase =
        !inZone && chance(random, CHASE_BASE_CHANCE - matchup.batter.ratings.discipline * CHASE_DISCIPLINE_SCALE);
    if (inZone && chance(random, FOUL_ON_SWING_CHANCE)) return pitchPlay('FOUL', context, { strikeKind: 'swinging' });
    if (chase)
        return pitchPlay(chance(random, CHASE_FOUL_CHANCE) ? 'FOUL' : 'STRIKE', context, { strikeKind: 'swinging' });
    return pitchPlay('STRIKE', context, { strikeKind: inZone ? 'looking' : 'swinging' });
}

function playContext(matchup: SimMatchup, pitchType: PitchType, location: PitchLocation): PlayContext {
    return { batter: matchup.batter, pitcher: matchup.pitcher, pitchType, location };
}

function choosePitch(pitcher: SimMatchup['pitcher'], random: () => number): PitchType {
    const arsenal: readonly PitchType[] = pitcher.ratings.arsenal.length > 0 ? pitcher.ratings.arsenal : ['Fastball'];
    return pickItem(random, arsenal);
}

function chooseZone(pitcher: SimMatchup['pitcher'], random: () => number): PitchLocation {
    const strikeChance = Math.min(
        STRIKE_CHANCE_MAX,
        STRIKE_CHANCE_BASE + pitcher.ratings.control * STRIKE_CONTROL_SCALE,
    );
    if (chance(random, strikeChance)) return { zone: 1 + pickIndexSafe(random, STRIKE_ZONE_COUNT) };
    return { zone: 10 + pickIndexSafe(random, CHASE_ZONE_COUNT) };
}

function pickIndexSafe(random: () => number, length: number): number {
    return Math.min(length - 1, Math.floor(random() * length));
}

function clamp01(value: number): number {
    return Math.min(CHANCE_CEILING, Math.max(CHANCE_FLOOR, value));
}
