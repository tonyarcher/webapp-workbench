import type { EngineGameState } from '../../local-game/rules/rule-engine';
import type { SimMatchup, SimPlayer, SimRoster } from '../game/types';

const DEFAULT_SPEED_RATING = 50;

export function matchupFromGame(engine: EngineGameState, home: SimRoster, away: SimRoster): SimMatchup {
    const offense = engine.half === 'TOP' ? away : home;
    const defense = engine.half === 'TOP' ? home : away;
    const batterIndex = engine.half === 'TOP' ? engine.awayBatterIdx : engine.homeBatterIdx;
    const batter = offense.lineup[batterIndex % offense.lineup.length] ?? offense.lineup[0];
    if (!batter) throw new Error('matchup needs a non-empty lineup');
    return { batter, pitcher: defense.pitcher, offense, defense };
}

export function playerBySlot(roster: SimRoster, slot: number | null): SimPlayer | undefined {
    if (slot == null || slot < 1) return undefined;
    return roster.lineup[slot - 1];
}

export function runnerSpeed(engine: EngineGameState, offense: SimRoster, baseIndex: number): number {
    const slot = engine.runnerSlots[baseIndex] ?? null;
    return playerBySlot(offense, slot)?.ratings.speed ?? DEFAULT_SPEED_RATING;
}
