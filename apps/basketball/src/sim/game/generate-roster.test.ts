import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../run/rng';
import { generateMatchup, generateSide } from './generate-roster';

const RNG_SEED = 3;
const ROSTER_SIZE = 12;

describe('generate-roster', () => {
    it('builds unique names and twelve players', () => {
        const side = generateSide(mulberry32(RNG_SEED), 'home', 'Harbor');
        expect(side.roster).toHaveLength(ROSTER_SIZE);
        expect(new Set(side.roster.map((p) => p.name)).size).toBe(ROSTER_SIZE);
        expect(new Set(side.roster.map((p) => p.jersey)).size).toBe(ROSTER_SIZE);
        expect(Object.keys(side.ratings)).toHaveLength(ROSTER_SIZE);
    });

    it('picks two different team names', () => {
        const matchup = generateMatchup(mulberry32(1));
        expect(matchup.home.teamName).not.toBe(matchup.away.teamName);
        const same = generateMatchup(() => 0);
        expect(same.home.teamName).not.toBe(same.away.teamName);
    });

    it('falls back when names collide', () => {
        const side = generateSide(() => 0, 'away', 'Same');
        expect(side.roster.some((player) => player.name.startsWith('Player'))).toBe(true);
    });
});
