import { formatPlaylistTxt } from '../src/services/export-txt';
import { findNowPlaying } from '../src/services/now-playing';
import { filterEntries, toListItems, weekDays } from '../src/services/list-items';
import type { PlaylistEntry, Weights } from '../src/types';

function assert(cond: boolean, msg: string): asserts cond {
    if (!cond) throw new Error(`FAIL: ${msg}`);
    console.log(`ok: ${msg}`);
}

const START_YEAR = 2026;
// Date.UTC months are 0-based: 8 is September.
const START_MONTH = 8;
const START_DAY = 1;
const ONE_SECOND_MS = 1_000;
const ONE_MINUTE_MS = 60_000;
const THREE_MINUTES_MS = 180_000;
const SIX_MINUTES_MS = 360_000;
const ONE_HOUR_MS = 3_600_000;
const HOURS_PER_DAY = 24;
const START = Date.UTC(START_YEAR, START_MONTH, START_DAY, 0, 0, 0);

const DEFAULT_WEIGHTS: Weights = {
    hitGravity: 70,
    goldLeak: 15,
    temperature: 40,
    separation: 60,
    powerOrbitMin: 90,
};

function entry(partial: Partial<PlaylistEntry> & Pick<PlaylistEntry, 'idx' | 'startsAt'>): PlaylistEntry {
    return {
        trackId: 't',
        artist: 'Artist',
        title: 'Title',
        durationMs: THREE_MINUTES_MS,
        rotation: 'power',
        era: 'current',
        ...partial,
    };
}

const txt = formatPlaylistTxt({
    stationName: 'Pulse 101',
    seed: 'autumn-oak',
    weights: DEFAULT_WEIGHTS,
    timeZone: 'UTC',
    entries: [
        entry({ idx: 0, startsAt: START, artist: 'The Chartliners', title: 'Neon Boulevard' }),
        entry({ idx: 1, startsAt: START + THREE_MINUTES_MS, artist: 'Luna Vox', title: 'Midnight Static' }),
    ],
});
assert(txt.startsWith('Pulse 101 — 2026-09-01 to 2026-09-08\n'), 'txt header station + week');
assert(txt.includes('seed: autumn-oak'), 'txt includes seed');
assert(txt.includes('2026-09-01 00:00  The Chartliners — Neon Boulevard'), 'txt first row');

const npEntries = [
    entry({ idx: 0, startsAt: START, durationMs: THREE_MINUTES_MS, trackId: 'a' }),
    entry({ idx: 1, startsAt: START + THREE_MINUTES_MS, durationMs: THREE_MINUTES_MS, trackId: 'b' }),
];
assert(findNowPlaying(npEntries, START - 1).kind === 'outside', 'now-playing before week');
const mid = findNowPlaying(npEntries, START + ONE_MINUTE_MS);
assert(mid.kind === 'track' && mid.entry.trackId === 'a', 'now-playing during first');
assert(findNowPlaying(npEntries, START + THREE_MINUTES_MS).kind === 'track', 'now-playing at boundary is next');
assert(findNowPlaying([], START).kind === 'outside', 'now-playing empty is outside');
assert(
    findNowPlaying(npEntries, START + SIX_MINUTES_MS + ONE_SECOND_MS).kind === 'outside',
    'now-playing after week is outside',
);

const listEntries = [
    entry({ idx: 0, startsAt: START, artist: 'A', title: 'One' }),
    entry({ idx: 1, startsAt: START + ONE_HOUR_MS, artist: 'B', title: 'Two' }),
    entry({ idx: 2, startsAt: START + HOURS_PER_DAY * ONE_HOUR_MS, artist: 'C', title: 'Three' }),
];
const items = toListItems(listEntries, 'all');
assert(items.filter((i) => i.kind === 'day').length === 2, 'list inserts day headers');
assert(weekDays(listEntries).length === 2, 'weekDays unique local days');
const firstDay = weekDays(listEntries)[0];
assert(!!firstDay, 'weekDays has first day');
assert(filterEntries(listEntries, firstDay.key).length >= 1, 'day filter matches weekDays key');

await import('./smoke-config.js');

console.log('\nAll smoke tests passed.');
