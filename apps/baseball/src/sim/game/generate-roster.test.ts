import { describe, expect, it } from 'vitest';
import { generateMatchup, generateRoster, lineupFromRoster, rosterFromLineup } from './generate-roster';
import { mulberry32 } from '../run/rng';

const OPPONENT_ROSTER_SEED = 3;
const MATCHUP_SEED = 99;
const MAX_PLAYER_RATING = 99;
const MIN_CONTACT_RATING = 25;
const FIELD_POSITION_COUNT = 9;
const MIN_PITCHER_ARSENAL_SIZE = 3;
const EXPECTED_LINEUP_SIZE = 9;
const TOLEDO_ROSTER_SEED = 7;

describe('generateRoster', () => {
    it('builds nine batters plus a pitcher with ratings in range', () => {
        const roster = generateRoster(mulberry32(TOLEDO_ROSTER_SEED), 'Toledo Mud Hens');
        expect(roster.teamName).toBe('Toledo Mud Hens');
        expect(roster.lineup).toHaveLength(EXPECTED_LINEUP_SIZE);
        expect(roster.pitcher.name.length).toBeGreaterThan(0);
        expect(roster.pitcher.ratings.arsenal).toContain('Fastball');
        expect(roster.pitcher.ratings.arsenal.length).toBeGreaterThanOrEqual(MIN_PITCHER_ARSENAL_SIZE);
        const positions = roster.lineup.map((player) => player.position);
        expect(new Set(positions).size).toBe(FIELD_POSITION_COUNT);
        for (const player of roster.lineup) {
            expect(player.ratings.contact).toBeGreaterThanOrEqual(MIN_CONTACT_RATING);
            expect(player.ratings.contact).toBeLessThanOrEqual(MAX_PLAYER_RATING);
            expect(player.bats === 'L' || player.bats === 'R').toBe(true);
        }
    });

    it('generates two different team names for a matchup', () => {
        const matchup = generateMatchup(mulberry32(MATCHUP_SEED));
        expect(matchup.home.teamName).not.toBe(matchup.away.teamName);
        expect(matchup.home.lineup[0]!.batterName).not.toBe(matchup.away.lineup[0]!.batterName);
    });

    it('wraps an existing lineup with generated ratings', () => {
        const roster = rosterFromLineup(
            mulberry32(OPPONENT_ROSTER_SEED),
            'Cubs',
            [{ batterName: 'Nico Hoerner', position: '2B', jerseyNumber: 2 }],
            'Shota Imanaga',
        );
        expect(roster.lineup[0]!.batterName).toBe('Nico Hoerner');
        expect(roster.pitcher.name).toBe('Shota Imanaga');
        expect(lineupFromRoster(roster)[0]).toEqual({ batterName: 'Nico Hoerner', position: '2B', jerseyNumber: 2 });
    });
});
