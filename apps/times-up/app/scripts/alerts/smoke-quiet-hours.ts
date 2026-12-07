// S3 smoke: the shared quiet-hours window. Local time, half-open, and an empty
// window when start and end match so a mistake cannot mute every alert.
import { assert } from '../smoke-assert';
import { memoryStorage } from '../storage/smoke-storage';
import {
    DEFAULT_QUIET_HOURS,
    formatMinute,
    isQuietAt,
    loadQuietHours,
    minutesOfDay,
    parseQuietHours,
    parseTimeValue,
    saveQuietHours,
} from '../../src/services/alerts/quiet-hours';

const DEFAULT_QUIET_END_HOUR = 7;
const DEFAULT_QUIET_START_HOUR = 22;
const TWO_HOURS_IN_MINUTES = 120;
const STORED_END_MINUTE = 1020;
const STORED_START_MINUTE = 540;
const FIVE_MINUTES = 5;
const MORNING_HOUR = 7;
const LAST_MINUTE_OF_HOUR = 59;
const LAST_HOUR_OF_DAY = 23;
const NINETY_MINUTES = 90;
const TEST_YEAR = 2026;
const NOON_HOUR = 12;
const BEFORE_DAYTIME_HOUR = 8;
const DAYTIME_END_HOUR = 17;
const DAYTIME_LAST_HOUR = 16;
const DAYTIME_START_HOUR = 9;
const PRE_QUIET_HOUR = 21;
const EARLY_MORNING_HOUR = 6;
const LATE_NIGHT_HOUR = 23;

assert(DEFAULT_QUIET_HOURS.enabled === false, 'quiet hours start off');
assert(DEFAULT_QUIET_HOURS.startMinute === DEFAULT_QUIET_START_HOUR * 60, 'the default window starts at 22:00');
assert(DEFAULT_QUIET_HOURS.endMinute === DEFAULT_QUIET_END_HOUR * 60, 'the default window ends at 07:00');

const overnight = { enabled: true, startMinute: DEFAULT_QUIET_START_HOUR * 60, endMinute: DEFAULT_QUIET_END_HOUR * 60 };
assert(isQuietAt(LATE_NIGHT_HOUR * 60, overnight), '23:00 is inside an overnight window');
assert(isQuietAt(0, overnight), 'midnight is inside an overnight window');
assert(
    isQuietAt(EARLY_MORNING_HOUR * 60 + LAST_MINUTE_OF_HOUR, overnight),
    '06:59 is still inside an overnight window',
);
assert(!isQuietAt(DEFAULT_QUIET_END_HOUR * 60, overnight), 'the end minute is outside the window');
assert(!isQuietAt(NOON_HOUR * 60, overnight), 'noon is outside an overnight window');
assert(!isQuietAt(PRE_QUIET_HOUR * 60 + LAST_MINUTE_OF_HOUR, overnight), 'the minute before the start is outside');
assert(isQuietAt(DEFAULT_QUIET_START_HOUR * 60, overnight), 'the start minute is inside the window');

const daytime = { enabled: true, startMinute: DAYTIME_START_HOUR * 60, endMinute: DAYTIME_END_HOUR * 60 };
assert(isQuietAt(DAYTIME_START_HOUR * 60, daytime), 'the start minute is inside a same-day window');
assert(isQuietAt(DAYTIME_LAST_HOUR * 60 + LAST_MINUTE_OF_HOUR, daytime), '16:59 is inside a same-day window');
assert(!isQuietAt(DAYTIME_END_HOUR * 60, daytime), 'the end minute is outside a same-day window');
assert(!isQuietAt(BEFORE_DAYTIME_HOUR * 60 + LAST_MINUTE_OF_HOUR, daytime), 'before a same-day window is not quiet');

assert(!isQuietAt(NOON_HOUR * 60, { ...daytime, enabled: false }), 'a disabled window is never quiet');
assert(
    !isQuietAt(NOON_HOUR * 60, { enabled: true, startMinute: 600, endMinute: 600 }),
    'an empty window is never quiet',
);

assert(
    minutesOfDay(new Date(TEST_YEAR, 0, 1, MORNING_HOUR, FIVE_MINUTES)) === MORNING_HOUR * 60 + FIVE_MINUTES,
    'minutesOfDay reads local hours and minutes',
);

assert(formatMinute(0) === '00:00', 'midnight formats as 00:00');
assert(formatMinute(NINETY_MINUTES) === '01:30', 'minutes format with a leading zero');
assert(formatMinute(LAST_HOUR_OF_DAY * 60 + LAST_MINUTE_OF_HOUR) === '23:59', 'the last minute formats');

assert(parseTimeValue('07:00') === MORNING_HOUR * 60, 'a time input parses to minutes');
assert(parseTimeValue('7:05') === MORNING_HOUR * 60 + FIVE_MINUTES, 'a single-digit hour parses');
assert(parseTimeValue('24:00') === null, 'hour 24 is rejected');
assert(parseTimeValue('07:60') === null, 'minute 60 is rejected');
assert(parseTimeValue('') === null, 'an empty value is rejected');
assert(parseTimeValue('nope') === null, 'garbage is rejected');

assert(parseQuietHours(null).enabled === false, 'no stored value yields the default');
assert(parseQuietHours('{').enabled === false, 'malformed JSON yields the default');
assert(parseQuietHours('null').enabled === false, 'a null document yields the default');
const parsed = parseQuietHours('{"enabled":true,"startMinute":540,"endMinute":1020}');
assert(
    parsed.enabled && parsed.startMinute === STORED_START_MINUTE && parsed.endMinute === STORED_END_MINUTE,
    'a stored window parses',
);
assert(
    parseQuietHours('{"enabled":true,"startMinute":-1,"endMinute":2000}').startMinute === DEFAULT_QUIET_START_HOUR * 60,
    'an out-of-range start falls back',
);
assert(parseQuietHours('{"enabled":"yes"}').enabled === false, 'only a true boolean enables the window');

const store = memoryStorage();
assert(loadQuietHours(store).enabled === false, 'an empty store yields the default');
saveQuietHours({ enabled: true, startMinute: 60, endMinute: 120 }, store);
const loaded = loadQuietHours(store);
assert(
    loaded.enabled && loaded.startMinute === 60 && loaded.endMinute === TWO_HOURS_IN_MINUTES,
    'the window round-trips through storage',
);
saveQuietHours({ enabled: true, startMinute: 9999, endMinute: -5 }, store);
assert(loadQuietHours(store).startMinute === DEFAULT_QUIET_START_HOUR * 60, 'saving clamps an invalid start');
assert(loadQuietHours(store).endMinute === DEFAULT_QUIET_END_HOUR * 60, 'saving clamps an invalid end');

console.log('ok: quiet hours window, parsing, and storage');
