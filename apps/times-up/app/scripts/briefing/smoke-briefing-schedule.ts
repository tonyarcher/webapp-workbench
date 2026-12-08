// K4 smoke: the scheduled-briefing preference. Opt-in, two slots a day, zone-synced.
import { assert } from '../smoke-assert';
import { memoryStorage } from '../storage/smoke-storage';
import {
    DEFAULT_BRIEFING_SCHEDULE,
    loadBriefingSchedule,
    parseBriefingSchedule,
    saveBriefingSchedule,
} from '../../src/services/brief/briefing-schedule';

const MORNING_MINUTE = 420;
const EVENING_MINUTE = 1140;
const CUSTOM_MORNING = 480;
const CUSTOM_EVENING = 1200;

assert(DEFAULT_BRIEFING_SCHEDULE.enabled === false, 'scheduled briefings start off (opt-in)');
assert(DEFAULT_BRIEFING_SCHEDULE.morningMinute === MORNING_MINUTE, 'the morning slot defaults to 07:00');
assert(DEFAULT_BRIEFING_SCHEDULE.eveningMinute === EVENING_MINUTE, 'the evening slot defaults to 19:00');

const parsed = parseBriefingSchedule(
    JSON.stringify({
        enabled: true,
        morningMinute: CUSTOM_MORNING,
        eveningMinute: CUSTOM_EVENING,
        zone: 'Europe/London',
    }),
    'UTC',
);
assert(parsed.enabled === true, 'an enabled schedule parses');
assert(parsed.morningMinute === CUSTOM_MORNING, 'the morning slot parses');
assert(parsed.eveningMinute === CUSTOM_EVENING, 'the evening slot parses');
assert(parsed.zone === 'Europe/London', 'the stored zone parses');

const garbage = parseBriefingSchedule('nope', 'America/Chicago');
assert(garbage.enabled === false, 'malformed JSON yields the disabled default');
assert(garbage.zone === 'America/Chicago', 'a missing zone falls back to the device zone');
assert(
    parseBriefingSchedule(JSON.stringify({ morningMinute: 99999 }), 'UTC').morningMinute === MORNING_MINUTE,
    'an out-of-range slot falls back to the default',
);

const storage = memoryStorage();
saveBriefingSchedule(
    { enabled: true, morningMinute: CUSTOM_MORNING, eveningMinute: CUSTOM_EVENING, zone: '' },
    storage,
);
const loaded = loadBriefingSchedule(storage);
assert(loaded.enabled === true && loaded.morningMinute === CUSTOM_MORNING, 'a saved schedule round-trips');
assert(typeof loaded.zone === 'string' && loaded.zone.length > 0, 'saving fills in the device zone');

console.log('ok: briefing schedule preference');
