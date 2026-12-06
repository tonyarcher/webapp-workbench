import type { GameState, PlayInput, ScoringEvent } from '../core/index.js';
import { chooseCall } from './coach';
import { between, chance, clamp, mixSeed, mulberry32 } from './rng';

const EXTRA_POINT_CHANCE = 0.93;
const TWO_POINT_CHANCE = 0.48;
const KICK_CLOCK_MIN_SEC = 4;
const KICK_CLOCK_MAX_SEC = 8;
const PLAY_CLOCK_MIN_SEC = 6;
const PLAY_CLOCK_MAX_SEC = 38;
const TOUCHBACK_CHANCE = 0.62;
const TOUCHBACK_YARDLINE = 25;
const OUT_OF_BOUNDS_CHANCE = 0.08;
const OUT_OF_BOUNDS_YARDLINE = 35;
const RETURN_YARDS_MIN = 15;
const RETURN_YARDS_MAX = 40;
const PUNT_YARDS_MIN = 32;
const PUNT_YARDS_MAX = 52;
const FG_SNAP_DISTANCE = 17;
const FG_MAKE_CLOSE = 0.96;
const FG_MAKE_MID = 0.88;
const FG_MAKE_LONG = 0.72;
const FG_MAKE_VERY_LONG = 0.48;
const FG_CLOSE_MAX = 30;
const FG_MID_MAX = 40;
const FG_LONG_MAX = 50;
const RUSH_YARDS_MIN = -3;
const RUSH_YARDS_MAX = 18;
const BREAKAWAY_CHANCE = 0.12;
const BREAKAWAY_MIN = 8;
const BREAKAWAY_MAX = 28;
const RUSH_YARDS_FLOOR = -8;
const FUMBLE_CHANCE = 0.015;
const SACK_CHANCE = 0.07;
const SACK_LOSS_MIN = 4;
const SACK_LOSS_MAX = 12;
const INTERCEPTION_CHANCE = 0.03;
const INT_RETURN_MAX = 12;
const INCOMPLETE_CHANCE = 0.32;
const PASS_GAIN_MIN = 3;
const PASS_GAIN_MAX = 22;
const END_ZONE_YARDLINE = 100;

export function rngForEngine(seed: number, game: GameState, eventCount: number): () => number {
    return mulberry32(
        mixSeed(
            seed,
            eventCount,
            game.clock.period,
            game.clock.gameClockSeconds,
            game.situation.down,
            game.situation.distance,
            game.situation.yardline100,
            game.score.home,
            game.score.away,
            game.kickoffPending ? 1 : 0,
            game.pendingTry ? 1 : 0,
        ),
    );
}

export function nextEvent(game: GameState, random: () => number): ScoringEvent {
    if (clockExpired(game)) return { type: 'period_end' };
    const call = chooseCall(game, random);
    const snap = game.clock.gameClockSeconds;
    const input = fillPlay(game, call.family, call.concept, call.hash, snap, random);
    return { type: 'play', input };
}

function clockExpired(game: GameState): boolean {
    if (game.pendingTry || game.kickoffPending || game.clock.untimed) return false;
    return game.clock.gameClockSeconds <= 0;
}

function fillPlay(
    game: GameState,
    family: PlayInput['family'],
    concept: PlayInput['concept'],
    hash: PlayInput['hash'],
    snap: number,
    random: () => number,
): PlayInput {
    const burn = clockBurn(family, random);
    const dead = game.clock.untimed ? snap : Math.max(0, snap - burn);
    const base: PlayInput = { family, snapClock: snap, deadClock: dead };
    if (concept !== undefined) base.concept = concept;
    if (hash !== undefined) base.hash = hash;
    if (family === 'kickoff') return kickoffInput(base, random);
    if (family === 'extra_point') return { ...base, extraPointMade: chance(random, EXTRA_POINT_CHANCE) };
    if (family === 'two_point') return { ...base, twoPointMade: chance(random, TWO_POINT_CHANCE) };
    if (family === 'punt') return puntInput(game, base, random);
    if (family === 'field_goal') return fgInput(game, base, random);
    return scrimmageInput(game, base, random);
}

function clockBurn(family: PlayInput['family'], random: () => number): number {
    if (family === 'kickoff' || family === 'punt' || family === 'field_goal')
        return between(random, KICK_CLOCK_MIN_SEC, KICK_CLOCK_MAX_SEC);
    if (family === 'extra_point' || family === 'two_point') return 0;
    return between(random, PLAY_CLOCK_MIN_SEC, PLAY_CLOCK_MAX_SEC);
}

function kickoffInput(base: PlayInput, random: () => number): PlayInput {
    if (chance(random, TOUCHBACK_CHANCE)) return { ...base, touchback: true, yards: TOUCHBACK_YARDLINE };
    if (chance(random, OUT_OF_BOUNDS_CHANCE))
        return { ...base, touchback: false, outOfBounds: true, yards: OUT_OF_BOUNDS_YARDLINE };
    return { ...base, touchback: false, yards: between(random, RETURN_YARDS_MIN, RETURN_YARDS_MAX) };
}

function puntInput(game: GameState, base: PlayInput, random: () => number): PlayInput {
    const yards = between(random, PUNT_YARDS_MIN, PUNT_YARDS_MAX);
    const touchback = game.situation.yardline100 - yards <= 0;
    return { ...base, yards, touchback };
}

function fgInput(game: GameState, base: PlayInput, random: () => number): PlayInput {
    const dist = game.situation.yardline100 + FG_SNAP_DISTANCE;
    const make =
        dist <= FG_CLOSE_MAX
            ? FG_MAKE_CLOSE
            : dist <= FG_MID_MAX
              ? FG_MAKE_MID
              : dist <= FG_LONG_MAX
                ? FG_MAKE_LONG
                : FG_MAKE_VERY_LONG;
    return { ...base, fieldGoalMade: chance(random, make) };
}

function scrimmageInput(game: GameState, base: PlayInput, random: () => number): PlayInput {
    const pass = base.concept === 'dropback' || base.concept === 'play_action' || base.concept === 'screen';
    if (pass) return passInput(game, base, random);
    return runInput(game, base, random);
}

function runInput(game: GameState, base: PlayInput, random: () => number): PlayInput {
    const toGoal = game.situation.yardline100;
    let yards = clamp(
        between(random, RUSH_YARDS_MIN, RUSH_YARDS_MAX) +
            (chance(random, BREAKAWAY_CHANCE) ? between(random, BREAKAWAY_MIN, BREAKAWAY_MAX) : 0),
        RUSH_YARDS_FLOOR,
        toGoal,
    );
    if (chance(random, FUMBLE_CHANCE)) return { ...base, yards: Math.min(yards, toGoal - 1), fumbleLost: true };
    const touchdown = yards >= toGoal;
    if (touchdown) yards = toGoal;
    const safety = !touchdown && toGoal - yards >= END_ZONE_YARDLINE;
    return { ...base, yards, touchdown, safety };
}

function passInput(game: GameState, base: PlayInput, random: () => number): PlayInput {
    const toGoal = game.situation.yardline100;
    if (chance(random, SACK_CHANCE)) {
        return { ...base, sack: true, yards: -between(random, SACK_LOSS_MIN, SACK_LOSS_MAX) };
    }
    if (chance(random, INTERCEPTION_CHANCE))
        return { ...base, interception: true, yards: between(random, 0, INT_RETURN_MAX) };
    if (chance(random, INCOMPLETE_CHANCE)) return { ...base, incomplete: true, yards: 0 };
    let yards = clamp(between(random, PASS_GAIN_MIN, PASS_GAIN_MAX), 0, toGoal);
    const touchdown = yards >= toGoal;
    if (touchdown) yards = toGoal;
    return { ...base, yards, touchdown };
}
