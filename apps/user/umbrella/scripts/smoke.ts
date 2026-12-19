import {
    appIconPaths,
    currentAppId,
    fetchAppsMeta,
    filterApps,
    parseGatewayCatalog,
    parseAppsMeta,
    partitionApps,
    saveAppsMeta,
} from '../src/index.ts';
import { APPS_BUTTON_STYLES } from '../src/apps-button-styles.ts';

const EXPECTED_VALID_ENTRIES = 3;

function assert(cond: boolean, msg: string): asserts cond {
    if (!cond) throw new Error('FAIL: ' + msg);
    console.log('ok: ' + msg);
}

const catalog = parseGatewayCatalog([
    { id: 'baseball', label: 'Baseball', path: '/baseball/' },
    { id: 'times-up', label: 'Times Up', path: '/times-up/' },
    { id: 'user-web', label: 'Accounts', path: '/auth/' },
    { id: 'Bad Id', label: 'Nope', path: '/nope/' },
    { id: 'baseball', label: 'Duplicate', path: '/dup/' },
    { id: 'fitness', label: 'Fitness', path: 'fitness' },
    'junk',
    null,
]);
assert(catalog.length === EXPECTED_VALID_ENTRIES, 'catalog keeps valid unique entries only');
assert(catalog[0]?.id === 'baseball', 'catalog order preserved');
assert(
    appIconPaths('/times-up/').join(',') === '/times-up/favicon.svg,/times-up/icon.svg',
    'icon candidates try favicon.svg then icon.svg',
);
assert(!APPS_BUTTON_STYLES.includes('.tile-letter'), 'tile styles never render a standalone letter fallback');
assert(APPS_BUTTON_STYLES.includes('.tile-icon[hidden]'), 'hidden tile icons stay hidden');
assert(parseGatewayCatalog(null).length === 0, 'non-array catalog is empty');
assert(parseGatewayCatalog({}).length === 0, 'object catalog is empty');

assert(filterApps(catalog, '').length === EXPECTED_VALID_ENTRIES, 'empty filter keeps all');
assert(
    filterApps(catalog, 'BALL')
        .map((e) => e.id)
        .join(',') === 'baseball',
    'filter matches label',
);
assert(filterApps(catalog, 'times-up').length === 1, 'filter matches id');
assert(filterApps(catalog, '/auth/').length === 1, 'filter matches path');
assert(filterApps(catalog, 'zzzz').length === 0, 'filter with no match is empty');

const partitioned = partitionApps(catalog, ['times-up', 'ghost', 'baseball']);
assert(
    partitioned.pinned.map((e) => e.id).join(',') === 'times-up,baseball',
    'pinned section follows pin order, unknown ids dropped',
);
assert(partitioned.rest.map((e) => e.id).join(',') === 'user-web', 'rest keeps catalog order');

assert(currentAppId(catalog, '/baseball/') === 'baseball', 'current app exact path');
assert(currentAppId(catalog, '/times-up/article/1') === 'times-up', 'current app nested path');
assert(currentAppId(catalog, '/auth/') === 'user-web', 'current app is accounts');
assert(currentAppId(catalog, '/elsewhere/') === null, 'unknown path has no current app');

assert(parseAppsMeta(null).appsFilter === '', 'null meta defaults empty');
assert(parseAppsMeta({}).appsPinned.length === 0, 'missing meta fields default');
const meta = parseAppsMeta({
    meta: { appsFilter: 'ball', appsPinned: ['baseball', 'baseball', 'Bad Id', true] },
});
assert(meta.appsFilter === 'ball', 'meta filter parsed');
assert(meta.appsPinned.join(',') === 'baseball', 'meta pinned deduped and slug-checked');
assert(parseAppsMeta({ appsFilter: 42 }).appsFilter === '', 'non-string filter defaults empty');

// Bearer cross-origin path: token in Authorization, credentials omitted,
// and saving skips the CSRF-token fetch entirely.
interface RecordedCall {
    url: string;
    credentials?: string | undefined;
    authorization?: string | undefined;
    csrf?: string | undefined;
}

function recordingFetch(calls: RecordedCall[], body: unknown): typeof globalThis.fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        calls.push({
            url: String(input),
            credentials: init?.credentials,
            authorization: headers['Authorization'],
            csrf: headers['X-CSRF-Token'],
        });
        return { ok: true, json: async () => body } as Response;
    }) as typeof globalThis.fetch;
}

const bearerCalls: RecordedCall[] = [];
const bearerMeta = await fetchAppsMeta('https://api.example.com/user-api///', {
    accessToken: async () => 'tok-123',
    fetch: recordingFetch(bearerCalls, { meta: { appsFilter: 'ball', appsPinned: ['baseball'] } }),
});
assert(bearerMeta?.appsFilter === 'ball', 'bearer fetch reads meta cross-origin');
assert(bearerCalls[0]?.authorization === 'Bearer tok-123', 'bearer fetch sends Authorization');
assert(bearerCalls[0]?.credentials === 'omit', 'bearer fetch omits credentials');
assert(bearerCalls[0]?.url === 'https://api.example.com/user-api/me', 'bearer fetch trims trailing slashes');

const cookieCalls: RecordedCall[] = [];
await fetchAppsMeta('https://api.example.com/user-api', {
    fetch: recordingFetch(cookieCalls, { meta: { appsFilter: '', appsPinned: [] } }),
});
assert(cookieCalls[0]?.authorization === undefined, 'cookie fetch sends no Authorization');
assert(cookieCalls[0]?.credentials === 'include', 'cookie fetch includes credentials');

const saveCalls: RecordedCall[] = [];
const bearerSaved = await saveAppsMeta(
    'https://api.example.com/user-api///',
    { appsFilter: 'x', appsPinned: [] },
    { accessToken: async () => 'tok-123', fetch: recordingFetch(saveCalls, {}) },
);
assert(bearerSaved === true, 'bearer save succeeds');
assert(saveCalls.length === 1, 'bearer save skips the CSRF fetch');
assert(saveCalls[0]?.authorization === 'Bearer tok-123', 'bearer save sends Authorization');
assert(saveCalls[0]?.url === 'https://api.example.com/user-api/me/meta', 'bearer save trims trailing slashes');

const cookieSaveCalls: RecordedCall[] = [];
const cookieSaved = await saveAppsMeta(
    'https://api.example.com/user-api',
    { appsFilter: 'x', appsPinned: [] },
    { fetch: recordingFetch(cookieSaveCalls, { csrf: 'csrf-tok' }) },
);
assert(cookieSaved === true, 'cookie save succeeds via CSRF pair');
assert(cookieSaveCalls.length === 2, 'cookie save fetches CSRF token first');
assert(cookieSaveCalls[1]?.csrf === 'csrf-tok', 'cookie save echoes CSRF header');
console.log('umbrella smoke passed');

import { readThemePreference, storeThemePreference, THEME_OPTIONS } from '../src/index.ts';

const EXPECTED_THEME_OPTION_COUNT = 4;
assert(THEME_OPTIONS.length === EXPECTED_THEME_OPTION_COUNT, 'theme options include system/light/dark/oled');
assert(THEME_OPTIONS[0]?.value === 'system', 'system is first theme option');

const memory = new Map<string, string>();
const originalLocalStorage = globalThis.localStorage;
Object.defineProperty(globalThis, 'localStorage', {
    value: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => {
            memory.set(key, value);
        },
        removeItem: (key: string) => {
            memory.delete(key);
        },
    },
    configurable: true,
});

storeThemePreference('test:theme', 'oled');
assert(readThemePreference('test:theme') === 'oled', 'theme preference round trips');
memory.set('test:theme', 'bogus');
assert(readThemePreference('test:theme') === 'system', 'unknown theme falls back to system');
assert(readThemePreference('missing:theme') === 'system', 'missing theme defaults to system');

Object.defineProperty(globalThis, 'localStorage', { value: originalLocalStorage, configurable: true });

import {
    DEFAULT_EMPTY_TEXT,
    MAX_BADGE_COUNT,
    MAX_VISIBLE_NOTIFICATIONS,
    NOTIFICATIONS_STYLES,
    formatBadgeCount,
    formatNotificationTime,
    normalizeNotifications,
    notificationAriaLabel,
    unreadNotificationCount,
    visibleNotifications,
} from '../src/index.ts';

assert(formatBadgeCount(0) === '', 'zero unread hides the badge');
assert(formatBadgeCount(1) === '1', 'one unread shows 1');
assert(formatBadgeCount(MAX_BADGE_COUNT) === String(MAX_BADGE_COUNT), 'badge shows the cap exactly');
assert(formatBadgeCount(MAX_BADGE_COUNT + 1) === MAX_BADGE_COUNT + '+', 'badge overflows to 99+');
assert(notificationAriaLabel(0) === 'Notifications', 'signed-out label omits count');
const SAMPLE_UNREAD = 3;
assert(
    notificationAriaLabel(SAMPLE_UNREAD) === 'Notifications (' + SAMPLE_UNREAD + ' unread)',
    'label carries unread count',
);

const normalized = normalizeNotifications([
    { id: 'a', title: 'First', unread: true },
    { id: 'a', title: 'Duplicate' },
    { id: '', title: 'Missing id' },
    { id: 'b', title: '   ' },
    { id: 'c', title: 'Second' },
]);
assert(normalized.map((item) => item.id).join(',') === 'a,c', 'normalization drops blank and duplicate entries');
assert(unreadNotificationCount(normalized) === 1, 'unread count ignores read and duplicate entries');
assert(unreadNotificationCount(null) === 0, 'missing items count as no unread');

const RECENT_MS = 10_000;
const FIVE_MINUTES_MS = 300_000;
const THREE_HOURS_MS = 10_800_000;
const TWO_DAYS_MS = 172_800_000;
const NOW_MS = new Date('2026-01-15T12:00:00Z').getTime();
const OLD_DATE_MS = new Date('2026-01-01T00:00:00Z').getTime();
const EXTRA_ITEMS = 3;
assert(formatNotificationTime(NOW_MS - RECENT_MS, NOW_MS) === 'just now', 'recent notifications read just now');
assert(formatNotificationTime(NOW_MS - FIVE_MINUTES_MS, NOW_MS) === '5m ago', 'minutes format');
assert(formatNotificationTime(NOW_MS - THREE_HOURS_MS, NOW_MS) === '3h ago', 'hours format');
assert(formatNotificationTime(NOW_MS - TWO_DAYS_MS, NOW_MS) === '2d ago', 'days format');
assert(formatNotificationTime(OLD_DATE_MS, NOW_MS) === '2026-01-01', 'old notifications fall back to date');
assert(formatNotificationTime(Number.NaN, NOW_MS) === '', 'invalid timestamps render nothing');

const many = Array.from({ length: MAX_VISIBLE_NOTIFICATIONS + EXTRA_ITEMS }, (_, index) => ({
    id: 'n' + index,
    title: 'Item ' + index,
}));
assert(visibleNotifications(many).length === MAX_VISIBLE_NOTIFICATIONS, 'visible list is bounded');
assert(visibleNotifications(undefined).length === 0, 'undefined items are empty');
assert(DEFAULT_EMPTY_TEXT.length > 0, 'empty state text exists');
assert(NOTIFICATIONS_STYLES.includes('.bell'), 'notification styles include the bell trigger');
assert(NOTIFICATIONS_STYLES.includes('.badge'), 'notification styles include the unread badge');
