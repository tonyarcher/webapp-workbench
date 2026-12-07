// B5 smoke: snooze hides only active ids, stores no article payload, and wakes
// naturally when the timestamp passes.
import { assert } from '../smoke-assert';
import { memoryStorage } from '../storage/smoke-storage';
import {
    activeSnoozedIds,
    loadSnoozed,
    parseSnoozeEntries,
    removeSnoozed,
    snoozeArticle,
    snoozeUntil,
} from '../../src/services/reading/snooze';
import type { Article } from '../../src/packages/core/types';

const SNOOZE_DURATION_MS = 60_000;
const SATURDAY = 6;
const MORNING_HOUR = 9;
const TOMORROW_DATE = 28;
const LATE_HOUR = 21;
const LATE_DAY = 27;
const LATE_YEAR = 2026;
const EVENING_HOUR = 20;
const LONG_SNOOZE_MS = 120_000;
const NOW_HOUR = 12;
const NOW_DAY = 27;
const NOW_YEAR = 2026;

const article = { id: 'a1', title: 'Private title', link: 'https://example.com/a1' } as Article;
const store = memoryStorage();
const now = new Date(NOW_YEAR, 10, NOW_DAY, NOW_HOUR, 0);

snoozeArticle(article, now.getTime() + SNOOZE_DURATION_MS, store);
assert(activeSnoozedIds(loadSnoozed(store), now.getTime()).has('a1'), 'an active snooze hides the row');
assert(
    !activeSnoozedIds(loadSnoozed(store), now.getTime() + LONG_SNOOZE_MS).has('a1'),
    'an expired snooze lets the row return',
);
const stored = JSON.stringify(loadSnoozed(store));
assert(!stored.includes('Private title') && !stored.includes('/a1'), 'snooze stores no article payload');

snoozeArticle(article, now.getTime() + LONG_SNOOZE_MS, store);
assert(loadSnoozed(store).length === 1, 'snoozing the same row again replaces its wake time');
removeSnoozed('a1', store);
assert(loadSnoozed(store).length === 0, 'removing a snooze clears it');
assert(parseSnoozeEntries('{').length === 0, 'malformed snooze JSON is ignored');
assert(parseSnoozeEntries(JSON.stringify([null, { id: 'a', until: 1 }])).length === 1, 'valid snooze rows survive');

const evening = snoozeUntil('tonight', now);
assert(new Date(evening).getHours() === EVENING_HOUR, 'tonight wakes at 20:00');
const late = new Date(LATE_YEAR, 10, LATE_DAY, LATE_HOUR, 0);
assert(
    new Date(snoozeUntil('tonight', late)).getDate() === TOMORROW_DATE,
    'after 20:00 tonight means tomorrow evening',
);
assert(new Date(snoozeUntil('tomorrow', now)).getHours() === MORNING_HOUR, 'tomorrow wakes at 09:00');
assert(new Date(snoozeUntil('weekend', now)).getDay() === SATURDAY, 'weekend wakes on Saturday');

const globals = globalThis as Record<string, unknown>;
const priorStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const shared = memoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: shared, configurable: true });
snoozeArticle(article, now.getTime() + SNOOZE_DURATION_MS);
shared.setItem('times-up:snoozed', JSON.stringify([{ id: 'other-tab', until: now.getTime() + SNOOZE_DURATION_MS }]));
assert(
    loadSnoozed().some((entry) => entry.id === 'other-tab'),
    "a readable store is re-read so other tabs' changes appear",
);
if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
else delete globals['localStorage'];

Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true });
snoozeArticle(article, now.getTime() + SNOOZE_DURATION_MS);
assert(activeSnoozedIds(loadSnoozed(), now.getTime()).has('a1'), 'a blocked store still hides for this session');
removeSnoozed('a1');
if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
else delete globals['localStorage'];

console.log('ok: snooze hides rows until their local wake time');
