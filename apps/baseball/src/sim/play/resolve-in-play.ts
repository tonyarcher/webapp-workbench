import type { EngineGameState } from '../../local-game/rules/rule-engine';
import { chance, pickItem } from '../run/rng';
import type { PitchLocation, PitchType, ResolvedPlay, SimMatchup, SimPlayer, SimPitcher } from '../game/types';

const CONTACT_WEIGHT = 0.55;
const POWER_WEIGHT = 0.45;
const STUFF_WEIGHT = 0.35;
const CONTACT_QUALITY_NOISE = 25;
const HIGH_QUALITY_THRESHOLD = 78;
const STRONG_QUALITY_THRESHOLD = 70;
const SOLID_QUALITY_THRESHOLD = 62;
const CONTACT_QUALITY_THRESHOLD = 52;
const POWER_HIT_BASE_CHANCE = 0.22;
const POWER_HIT_SCALE = 0.004;
const SPEED_HIT_BASE_CHANCE = 0.12;
const SPEED_HIT_SCALE = 0.002;
const SOLID_HIT_CHANCE = 0.35;
const POS_2B = 4;
const POS_SS = 6;
const POS_LF = 7;
const POS_CF = 8;
const POS_RF = 9;
const ERROR_CHANCE = 0.06;
const FIELDER_CHOICE_CHANCE = 0.08;
const SAC_FLY_QUALITY_THRESHOLD = 40;
const SAC_FLY_CHANCE = 0.4;
const GROUNDOUT_BASE_CHANCE = 0.22;
const GB_TENDENCY_SCALE = 0.004;
const DOUBLE_PLAY_BASE_CHANCE = 0.28;
const DOUBLE_PLAY_SPEED_SCALE = 0.002;
const FLYOUT_CHANCE = 0.35;
const LINE_OUT_CHANCE = 0.5;

const HIT_LOCATIONS = ['Left Field', 'Center Field', 'Right Field', 'Gap', 'Down the Line', 'Infield'] as const;

export const INFIELD_POS = [
    { location: 'Pitcher (1)', fieldPos: 1 },
    { location: 'Catcher (2)', fieldPos: 2 },
    { location: '1st Base (3)', fieldPos: 3 },
    { location: '2nd Base (4)', fieldPos: 4 },
    { location: '3rd Base (5)', fieldPos: 5 },
    { location: 'Shortstop (6)', fieldPos: 6 },
] as const;

export const OUTFIELD_POS = [
    { location: 'Left Field (7)', fieldPos: 7 },
    { location: 'Center Field (8)', fieldPos: 8 },
    { location: 'Right Field (9)', fieldPos: 9 },
] as const;

export interface PlayContext {
    batter: SimPlayer;
    pitcher: SimPitcher;
    pitchType: PitchType;
    location: PitchLocation;
}

export function resolveInPlay(
    engine: EngineGameState,
    matchup: SimMatchup,
    context: PlayContext,
    random: () => number,
): ResolvedPlay {
    const quality = contactQuality(matchup, random);
    return (
        resolveHitQuality(quality, matchup, context, random) ??
        resolveInPlayOut(engine, matchup, context, random, quality)
    );
}

export function pitchPlay(type: string, context: PlayContext, extra: Record<string, unknown> = {}): ResolvedPlay {
    return {
        type,
        detail: {
            pitchType: context.pitchType,
            pitchLocation: context.location,
            bats: context.batter.bats,
            throws: context.pitcher.throws,
            ...extra,
        },
    };
}

export function inPlayPlay(
    type: string,
    context: PlayContext,
    extra: { location?: string; fieldPos?: number; doublePlay?: boolean },
): ResolvedPlay {
    return pitchPlay(type, context, extra);
}

function contactQuality(matchup: SimMatchup, random: () => number): number {
    return (
        matchup.batter.ratings.contact * CONTACT_WEIGHT +
        matchup.batter.ratings.power * POWER_WEIGHT -
        matchup.pitcher.ratings.stuff * STUFF_WEIGHT +
        random() * CONTACT_QUALITY_NOISE
    );
}

function resolveHitQuality(
    quality: number,
    matchup: SimMatchup,
    context: PlayContext,
    random: () => number,
): ResolvedPlay | null {
    if (
        quality > HIGH_QUALITY_THRESHOLD &&
        chance(random, POWER_HIT_BASE_CHANCE + matchup.batter.ratings.power * POWER_HIT_SCALE)
    ) {
        return inPlayPlay('HOME_RUN', context, outfieldHit(random));
    }
    if (
        quality > STRONG_QUALITY_THRESHOLD &&
        chance(random, SPEED_HIT_BASE_CHANCE + matchup.batter.ratings.speed * SPEED_HIT_SCALE)
    ) {
        return inPlayPlay('TRIPLE', context, outfieldHit(random));
    }
    if (quality > SOLID_QUALITY_THRESHOLD && chance(random, SOLID_HIT_CHANCE)) {
        return inPlayPlay('DOUBLE', context, outfieldHit(random));
    }
    if (quality > CONTACT_QUALITY_THRESHOLD) {
        return inPlayPlay('SINGLE', context, {
            location: pickItem(random, HIT_LOCATIONS),
            fieldPos: pickItem(random, [POS_LF, POS_CF, POS_RF, POS_2B, POS_SS]),
        });
    }
    return null;
}

function resolveInPlayOut(
    engine: EngineGameState,
    matchup: SimMatchup,
    context: PlayContext,
    random: () => number,
    quality: number,
): ResolvedPlay {
    return (
        resolveRareReach(engine, context, random) ??
        resolveSacFly(engine, context, random, quality) ??
        resolvePlainOut(engine, matchup, context, random)
    );
}

function resolveRareReach(engine: EngineGameState, context: PlayContext, random: () => number): ResolvedPlay | null {
    if (chance(random, ERROR_CHANCE)) {
        return inPlayPlay('ERROR', context, pickItem(random, [...INFIELD_POS, ...OUTFIELD_POS]));
    }
    if (engine.runners[0] && chance(random, FIELDER_CHOICE_CHANCE)) {
        return inPlayPlay('FIELDER_CHOICE', context, pickItem(random, INFIELD_POS));
    }
    return null;
}

function resolveSacFly(
    engine: EngineGameState,
    context: PlayContext,
    random: () => number,
    quality: number,
): ResolvedPlay | null {
    if (engine.runners[2] && engine.outs < 2 && quality > SAC_FLY_QUALITY_THRESHOLD && chance(random, SAC_FLY_CHANCE)) {
        return inPlayPlay('SACRIFICE_FLY', context, pickItem(random, OUTFIELD_POS));
    }
    return null;
}

function resolvePlainOut(
    engine: EngineGameState,
    matchup: SimMatchup,
    context: PlayContext,
    random: () => number,
): ResolvedPlay {
    const gb = matchup.pitcher.ratings.gbTendency;
    if (chance(random, GROUNDOUT_BASE_CHANCE + gb * GB_TENDENCY_SCALE)) {
        const doublePlay = Boolean(
            engine.runners[0] &&
                engine.outs < 2 &&
                chance(random, DOUBLE_PLAY_BASE_CHANCE - matchup.batter.ratings.speed * DOUBLE_PLAY_SPEED_SCALE),
        );
        return inPlayPlay('GROUNDOUT', context, { ...pickItem(random, INFIELD_POS), doublePlay });
    }
    if (chance(random, FLYOUT_CHANCE)) return inPlayPlay('FLYOUT', context, pickItem(random, OUTFIELD_POS));
    if (chance(random, LINE_OUT_CHANCE))
        return inPlayPlay('LINE_OUT', context, pickItem(random, [...INFIELD_POS, ...OUTFIELD_POS]));
    return inPlayPlay('POP_OUT', context, pickItem(random, INFIELD_POS));
}

function outfieldHit(random: () => number): { location: string; fieldPos: number } {
    const fieldPos = pickItem(random, [POS_LF, POS_CF, POS_RF]);
    return { location: pickItem(random, HIT_LOCATIONS), fieldPos };
}
