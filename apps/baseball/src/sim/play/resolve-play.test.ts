import { describe, expect, it } from 'vitest';
import { createGame, reduceGame } from '../../local-game/rules/rule-engine';
import type { ScoringEventType } from '../../local-game/rules/rule-engine';
import { generateRoster } from '../game/generate-roster';
import { matchupFromGame } from './matchup';
import { mulberry32 } from '../run/rng';
import { nextPlay } from './resolve-play';
import { toScoringEvent } from '../game/simulate-game';

const FIXED_RNG_VALUE = 0.1;
const AWAY_ROSTER_SEED = 6;
const HOME_ROSTER_SEED = 5;
const PLAY_SEED_BASE_LONG_GAME = 2000;
const MAX_PLAYS_LONG_GAME = 200;
const MAX_ZONE_INDEX = 17;
const FIELD_POSITION_COUNT = 9;
const PLAY_SEED_BASE_SHORT_GAME = 1000;
const MAX_PLAYS_SHORT_GAME = 80;

const LEGAL: ScoringEventType[] = [
    'BALL',
    'STRIKE',
    'FOUL',
    'STRIKEOUT',
    'WALK',
    'HIT_BY_PITCH',
    'SINGLE',
    'DOUBLE',
    'TRIPLE',
    'HOME_RUN',
    'GROUNDOUT',
    'FLYOUT',
    'LINE_OUT',
    'POP_OUT',
    'SACRIFICE_FLY',
    'SACRIFICE_BUNT',
    'ERROR',
    'FIELDER_CHOICE',
    'STOLEN_BASE',
    'CAUGHT_STEALING',
    'WILD_PITCH',
    'PASSED_BALL',
    'BALK',
];

describe('nextPlay', () => {
    it('emits only legal scoring events and valid extras', () => {
        const home = generateRoster(mulberry32(HOME_ROSTER_SEED), 'Home');
        const away = generateRoster(mulberry32(AWAY_ROSTER_SEED), 'Away');
        let engine = createGame({
            homeName: home.teamName,
            awayName: away.teamName,
            homeLineup: home.lineup,
            awayLineup: away.lineup,
            totalInnings: 3,
            homePitcherName: home.pitcher.name,
            awayPitcherName: away.pitcher.name,
        });
        for (let i = 0; i < MAX_PLAYS_SHORT_GAME && !engine.over; i++) {
            const play = nextPlay(
                engine,
                matchupFromGame(engine, home, away),
                mulberry32(PLAY_SEED_BASE_SHORT_GAME + i),
            );
            expect(LEGAL, play.type).toContain(play.type);
            const fieldPos = play.detail['fieldPos'];
            if (typeof fieldPos === 'number') {
                expect(fieldPos).toBeGreaterThanOrEqual(1);
                expect(fieldPos).toBeLessThanOrEqual(FIELD_POSITION_COUNT);
            }
            const zone = (play.detail['pitchLocation'] as { zone?: number } | undefined)?.zone;
            if (typeof zone === 'number') {
                expect(zone).toBeGreaterThanOrEqual(1);
                expect(zone).toBeLessThanOrEqual(MAX_ZONE_INDEX);
            }
            if (play.type === 'STOLEN_BASE' || play.type === 'CAUGHT_STEALING') {
                expect(engine.runners[(Number(play.detail['base']) || 2) - 2]).toBe(true);
            }
            engine = reduceGame(engine, toScoringEvent(play));
        }
    });

    it('paints called balls outside the strike zone', () => {
        const home = generateRoster(mulberry32(HOME_ROSTER_SEED), 'Home');
        const away = generateRoster(mulberry32(AWAY_ROSTER_SEED), 'Away');
        let engine = createGame({
            homeName: home.teamName,
            awayName: away.teamName,
            homeLineup: home.lineup,
            awayLineup: away.lineup,
            totalInnings: 9,
            homePitcherName: home.pitcher.name,
            awayPitcherName: away.pitcher.name,
        });
        let balls = 0;
        for (let i = 0; i < MAX_PLAYS_LONG_GAME && !engine.over; i++) {
            const play = nextPlay(
                engine,
                matchupFromGame(engine, home, away),
                mulberry32(PLAY_SEED_BASE_LONG_GAME + i),
            );
            if (play.type === 'BALL') {
                balls += 1;
                expect((play.detail['pitchLocation'] as { zone: number }).zone).toBeGreaterThanOrEqual(10);
            }
            engine = reduceGame(engine, toScoringEvent(play));
        }
        expect(balls).toBeGreaterThan(0);
    });

    it('picks a pitch from the pitcher arsenal', () => {
        const home = generateRoster(mulberry32(HOME_ROSTER_SEED), 'Home');
        const away = generateRoster(mulberry32(AWAY_ROSTER_SEED), 'Away');
        home.pitcher.ratings.arsenal = ['Fastball', 'Slider'];
        const engine = createGame({
            homeName: home.teamName,
            awayName: away.teamName,
            homeLineup: home.lineup,
            awayLineup: away.lineup,
            totalInnings: 9,
            homePitcherName: home.pitcher.name,
            awayPitcherName: away.pitcher.name,
        });
        const play = nextPlay(engine, matchupFromGame(engine, home, away), () => FIXED_RNG_VALUE);
        if (play.detail['pitchType']) {
            expect(['Fastball', 'Slider']).toContain(play.detail['pitchType']);
        }
    });
});
