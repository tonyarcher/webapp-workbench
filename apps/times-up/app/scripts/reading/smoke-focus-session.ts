import { assert } from '../smoke-assert.js';
import type { Article } from '../../src/packages/core/types.js';
import { savedSnapshotToArticle } from '../../src/services/syncing/saved-queue.js';
import {
    clearFocusSession,
    finishFocusSession,
    loadFocusSession,
    loadFocusStreak,
    localDateKey,
    markFocusDone,
    rankFocusQueue,
    recordKeptSession,
    remainingFocusIds,
    stageFocusSeed,
    startFocusSession,
    takeFocusSeed,
} from '../../src/services/reading/focus-session.js';

const TEST_MORNING_HOUR = 9;
const TEST_DAY_SIXTEEN = 16;
const TEST_YEAR = 2026;
const TEST_EVENING_HOUR = 18;
const TEST_DAY_FIFTEEN = 15;
const SESSION_QUEUE_LIMIT = 3;
const MINUTE_MS = 60_000;
const SESSION_START_MS = 1_000_000;
const ARTICLE_D_PRIMARY = 7;
const ARTICLE_B_SECONDARY = 9;
const ARTICLE_B_PRIMARY = 9;
const ARTICLE_A_SECONDARY = 3;
const ARTICLE_A_PRIMARY = 5;

function makeStore(): Storage {
    const data = new Map<string, string>();
    return {
        get length() {
            return data.size;
        },
        clear() {
            data.clear();
        },
        getItem(key: string) {
            return data.has(key) ? data.get(key)! : null;
        },
        key(index: number) {
            return [...data.keys()][index] ?? null;
        },
        removeItem(key: string) {
            data.delete(key);
        },
        setItem(key: string, value: string) {
            data.set(key, value);
        },
    } as Storage;
}

const g = globalThis as Record<string, unknown>;
g['localStorage'] = makeStore();
const prevWindow = g['window'];
g['window'] = {
    ...(typeof prevWindow === 'object' && prevWindow ? (prevWindow as object) : {}),
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
};

function art(id: string, read: 0 | 1, hot = 0, published = 0): Article {
    return {
        id,
        feedId: 'f',
        guid: id,
        title: `Title ${id}`,
        published,
        fetchedAt: 0,
        read,
        starred: false,
        popularity: 0,
        hot,
    };
}

clearFocusSession();
assert(loadFocusSession() === null, 'no focus session initially');
assert(loadFocusStreak().kept === 0, 'streak starts at zero');

const articles = [
    art('a', 0, ARTICLE_A_PRIMARY, ARTICLE_A_SECONDARY),
    art('b', 1, ARTICLE_B_PRIMARY, ARTICLE_B_SECONDARY),
    art('c', 0, 1, 1),
    art('d', 0, ARTICLE_D_PRIMARY, 2),
];
stageFocusSeed([art('alert', 0, 0, 0)]);
assert(takeFocusSeed()?.[0]?.id === 'alert', 'alert rows stage a focus seed');
assert(takeFocusSeed() === null, 'a focus seed is consumed once');
const queue = rankFocusQueue(articles, 2);
assert(queue.length === 2, 'focus queue respects limit');
assert(
    queue.every((a) => a.read === 0),
    'focus queue excludes read articles',
);

const started = startFocusSession(articles, 10 * MINUTE_MS, SESSION_START_MS, SESSION_QUEUE_LIMIT);
assert(started.status === 'running', 'started focus session is running');
assert(started.queueIds.length === SESSION_QUEUE_LIMIT, 'started focus session queues unread articles');
assert(started.endsAt === SESSION_START_MS + 10 * MINUTE_MS, 'focus session endsAt set from duration');
const prioritized = startFocusSession(articles, MINUTE_MS, 0, SESSION_QUEUE_LIMIT, ['d', 'a', 'b']);
assert(prioritized.queueIds.join(',') === 'd,a,c', 'saved or alert priority rows lead the focus queue');
const saved = savedSnapshotToArticle({
    id: 'shared:example.com/story',
    title: 'Shared story',
    link: 'https://example.com/story',
    savedAt: 1,
});
assert(
    saved.id === 'shared:example.com/story' && saved.feedId === 'saved',
    'saved links adapt into focus queue articles',
);

const doneOne = markFocusDone(started, started.queueIds[0]!);
assert(doneOne.doneIds.length === 1, 'markFocusDone records article once');
const doneAgain = markFocusDone(doneOne, started.queueIds[0]!);
assert(doneAgain.doneIds.length === 1, 'markFocusDone is idempotent');
assert(remainingFocusIds(doneOne).length === 2, 'remainingFocusIds excludes done');

const finished = finishFocusSession(doneOne);
assert(finished.status === 'done', 'finishFocusSession marks done');
assert(loadFocusSession()?.status === 'done', 'focus session persists');

clearFocusSession();
assert(loadFocusSession() === null, 'clearFocusSession removes session');

const day = localDateKey(new Date(TEST_YEAR, 10, TEST_DAY_FIFTEEN, TEST_MORNING_HOUR, 0, 0).getTime());
assert(day === '2026-11-15', 'localDateKey formats local date');

(globalThis as Record<string, unknown>)['localStorage'] = makeStore();
const s1 = recordKeptSession(new Date(TEST_YEAR, 10, TEST_DAY_FIFTEEN, TEST_MORNING_HOUR, 0, 0).getTime());
assert(s1.kept === 1, 'recordKeptSession increments kept');
const s2 = recordKeptSession(new Date(TEST_YEAR, 10, TEST_DAY_FIFTEEN, TEST_EVENING_HOUR, 0, 0).getTime());
assert(s2.kept === 1, 'recordKeptSession counts once per day');
const s3 = recordKeptSession(new Date(TEST_YEAR, 10, TEST_DAY_SIXTEEN, TEST_MORNING_HOUR, 0, 0).getTime());
assert(s3.kept === 2, 'recordKeptSession increments on new day');

console.log('smoke-focus-session: ok');
