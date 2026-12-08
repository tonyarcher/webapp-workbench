import { boxRows, findPlayer, formatMinutes } from '../../core/index.js';
import type { GameState, PlayerStatLine, TeamId } from '../../core/index.js';

const NAME_COLUMN_WIDTH = 14;
const STAT_COLUMN_WIDTH = 4;
const WIDE_COLUMN_WIDTH = 5;
const FG_FGA_COLUMN_WIDTH = 6;

export function boxScoreText(engine: GameState, team: TeamId, teamName: string): string {
    const rows = boxRows(engine, team);
    const lines = rows.map((row) => formatRow(engine, team, row));
    return [`${teamName}`, 'Player  MIN  PTS  FG  3P  FT  AST  REB', ...lines].join('\n');
}

function formatRow(engine: GameState, team: TeamId, row: PlayerStatLine): string {
    const roster = team === 'home' ? engine.home.roster : engine.away.roster;
    const player = findPlayer(roster, row.playerId);
    const name = player === undefined ? row.playerId : player.name;
    const reb = row.orb + row.drb;
    return [
        name.padEnd(NAME_COLUMN_WIDTH, ' ').slice(0, NAME_COLUMN_WIDTH),
        formatMinutes(row.seconds).padStart(WIDE_COLUMN_WIDTH, ' '),
        String(row.pts).padStart(STAT_COLUMN_WIDTH, ' '),
        `${row.fgm}-${row.fga}`.padStart(FG_FGA_COLUMN_WIDTH, ' '),
        `${row.tpm}-${row.tpa}`.padStart(WIDE_COLUMN_WIDTH, ' '),
        `${row.ftm}-${row.fta}`.padStart(WIDE_COLUMN_WIDTH, ' '),
        String(row.ast).padStart(STAT_COLUMN_WIDTH, ' '),
        String(reb).padStart(STAT_COLUMN_WIDTH, ' '),
    ].join(' ');
}
