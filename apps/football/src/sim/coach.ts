import type { GameState, HashMark, PlayConcept, PlayFamily, Situation } from '../core/index.js';
import { chance } from './rng';

const HASH_COUNT = 3;
const TWO_POINT_CHANCE = 0.08;
const PLAY_ACTION_CHANCE = 0.2;
const RUN_CHANCE_FIRST_DOWN = 0.58;
const RUN_CHANCE_OTHER_DOWN = 0.48;
const OUTSIDE_ZONE_CHANCE = 0.4;
const THIRD_DOWN = 3;
const FOURTH_DOWN = 4;
const LONG_YARDAGE_DISTANCE = 8;
const SHORT_YARDAGE_DISTANCE = 5;
const FIELD_GOAL_RANGE_YARDLINE = 42;
const MIDFIELD_YARDLINE = 50;
const SHORT_YARDAGE_GO_CHANCE = 0.4;
const FIELD_GOAL_CHANCE = 0.7;

export interface SimCall {
    family: PlayFamily;
    concept?: PlayConcept;
    hash?: HashMark;
}

const HASHES: HashMark[] = ['left', 'middle', 'right'];

export function chooseHash(random: () => number): HashMark {
    return HASHES[Math.min(2, Math.floor(random() * HASH_COUNT))] ?? 'middle';
}

export function chooseCall(game: GameState, random: () => number): SimCall {
    const hash = chooseHash(random);
    if (game.kickoffPending) return { family: 'kickoff', hash };
    if (game.pendingTry) return tryCall(random, hash);
    return scrimmageCall(game.situation, random, hash);
}

function tryCall(random: () => number, hash: HashMark): SimCall {
    return chance(random, TWO_POINT_CHANCE) ? { family: 'two_point', hash } : { family: 'extra_point', hash };
}

function scrimmageCall(situation: Situation, random: () => number, hash: HashMark): SimCall {
    const { down, distance, yardline100 } = situation;
    if (down === FOURTH_DOWN) return fourthDownCall(yardline100, distance, random, hash);
    if (isLong(down, distance)) {
        return { family: 'scrimmage', concept: chance(random, PLAY_ACTION_CHANCE) ? 'play_action' : 'dropback', hash };
    }
    if (chance(random, down === 1 ? RUN_CHANCE_FIRST_DOWN : RUN_CHANCE_OTHER_DOWN)) {
        return {
            family: 'scrimmage',
            concept: chance(random, OUTSIDE_ZONE_CHANCE) ? 'outside_zone' : 'inside_zone',
            hash,
        };
    }
    return { family: 'scrimmage', concept: 'dropback', hash };
}

function isLong(down: number, distance: number): boolean {
    return distance >= LONG_YARDAGE_DISTANCE || (down === THIRD_DOWN && distance >= SHORT_YARDAGE_DISTANCE);
}

function fourthDownCall(yardline100: number, distance: number, random: () => number, hash: HashMark): SimCall {
    const fgRange = yardline100 <= FIELD_GOAL_RANGE_YARDLINE;
    if (distance <= 2 && yardline100 <= MIDFIELD_YARDLINE && chance(random, SHORT_YARDAGE_GO_CHANCE)) {
        return { family: 'scrimmage', concept: 'qb_sneak', hash };
    }
    if (fgRange && (distance > 2 || chance(random, FIELD_GOAL_CHANCE))) {
        return { family: 'field_goal', hash };
    }
    if (!fgRange) return { family: 'punt', hash };
    return { family: 'field_goal', hash };
}
