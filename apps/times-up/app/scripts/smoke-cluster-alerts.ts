// Cluster-break alerts: the breaking predicate, snapshot, payload, and check flow.
import { assert } from './smoke-assert';
import { memoryStorage } from './smoke-storage';
import {
    BREAKING_MIN_GROWTH,
    BREAKING_MIN_MEMBERS,
    breakingClusters,
    buildClusterNotification,
    clearClusterSnapshot,
    clusterAlertCounts,
    CLUSTER_NOTIFICATION_TAG,
    isBreakingCluster,
    loadClusterSnapshot,
    newClusterAlerts,
    parseClusterSnapshot,
    runClusterAlertCheck,
    saveClusterSnapshot,
} from '../src/services/cluster-alerts';
import type { AlertNotificationPayload } from '../src/services/alert-notifications';
import type { QuietHours } from '../src/services/quiet-hours';

const big = (id: string, memberCount: number, growthRate: number) => ({ id, memberCount, growthRate });

assert(!isBreakingCluster(big('a', 4, 1)), 'four feeds is not breaking');
assert(
    !isBreakingCluster(big('a', BREAKING_MIN_MEMBERS, BREAKING_MIN_GROWTH - 0.01)),
    'a settled cluster is not breaking',
);
assert(isBreakingCluster(big('a', BREAKING_MIN_MEMBERS, BREAKING_MIN_GROWTH)), 'five bursting feeds break');
assert(!isBreakingCluster(big('a', 18, 0.01)), 'a stale giant is not breaking');
assert(!isBreakingCluster(big('a', 0, 0)), 'an empty cluster is not breaking');

const mixed = [big('a', 6, 1), big('b', 3, 1), big('c', 18, 0.01), big('d', 5, 0.5)];
const breaking = breakingClusters(mixed);
assert(
    breaking.length === 2 && breaking[0]!.id === 'a' && breaking[1]!.id === 'd',
    'only bursting multi-feed clusters break',
);

const counts = clusterAlertCounts(breaking);
assert(counts['a'] === 6 && counts['d'] === 5, 'snapshot counts are member counts per cluster');

assert(newClusterAlerts({}, { a: 6 }) === 6, 'a first sighting counts every member');
assert(newClusterAlerts({ a: 6 }, { a: 6 }) === 0, 'an unchanged cluster adds nothing');
assert(newClusterAlerts({ a: 6 }, { a: 8 }) === 2, 'only growth counts');
assert(newClusterAlerts({ a: 8 }, { a: 5 }) === 0, 'a shrink never offsets');
assert(newClusterAlerts({ gone: 9 }, {}) === 0, 'a merged cluster adds nothing');

const one = buildClusterNotification(1);
assert(one.title === 'Times Up breaking', 'the title names the app and the burst');
assert(one.body === '1 breaking story is developing.', 'one break reads singular');
assert(one.tag === CLUSTER_NOTIFICATION_TAG, 'breaks collapse under their own tag');
assert(one.data.route === '/alerts', 'the deep link is the app alerts route');
const many = buildClusterNotification(4);
assert(many.body === '4 breaking-story updates.', 'many breaks read plural');
const payload = JSON.stringify(many).toLowerCase();
for (const forbidden of ['http', 'article', 'token', 'user', '@']) {
    assert(!payload.includes(forbidden), 'the break payload carries no ' + forbidden + ' data');
}

assert(JSON.stringify(parseClusterSnapshot(null)) === '{}', 'no snapshot parses as empty');
assert(JSON.stringify(parseClusterSnapshot('{')) === '{}', 'malformed snapshot parses as empty');
assert(parseClusterSnapshot('{\"a\":5}')['a'] === 5, 'a stored count parses');
assert(parseClusterSnapshot('{\"a\":0}')['a'] === undefined, 'zero counts are dropped');

const store = memoryStorage();
saveClusterSnapshot({ a: 6 }, store);
assert(loadClusterSnapshot(store)['a'] === 6, 'the snapshot round-trips through storage');
clearClusterSnapshot(store);
assert(loadClusterSnapshot(store)['a'] === undefined, 'clearing drops the snapshot');

const quietOff: QuietHours = { enabled: false, startMinute: 22 * 60, endMinute: 7 * 60 };
const quietOn: QuietHours = { enabled: true, startMinute: 22 * 60, endMinute: 7 * 60 };
const noon = new Date(2026, 0, 1, 12, 0);
const late = new Date(2026, 0, 1, 23, 30);

let shown: AlertNotificationPayload[] = [];
const shownCount = (): number => shown.length;
const deps = {
    fetchClusters: async () => [big('a', 6, 1)],
    show: async (p: AlertNotificationPayload) => {
        shown.push(p);
        return true;
    },
    storage: store,
    now: noon,
    permission: 'granted' as const,
    quietHours: quietOff,
};

shown = [];
clearClusterSnapshot(store);
assert((await runClusterAlertCheck({ ...deps, hidden: false })) === 'focused', 'a focused tab does not notify');
assert(shownCount() === 0, 'nothing was shown while focused');
assert(loadClusterSnapshot(store)['a'] === 6, 'a focused check records the baseline');

shown = [];
assert(
    (await runClusterAlertCheck({ ...deps, hidden: true })) === 'no-new-hits',
    'a baseline makes the same burst old',
);
assert(shownCount() === 0, 'no repeat for an unchanged burst');

clearClusterSnapshot(store);
assert((await runClusterAlertCheck({ ...deps, hidden: true })) === 'shown', 'a new burst in a hidden tab notifies');
assert(shownCount() === 1, 'one collapsed notification is shown');
assert(shown[0]!.body === '6 breaking-story updates.', 'the notification carries the member count');
assert((await runClusterAlertCheck({ ...deps, hidden: true })) === 'no-new-hits', 'the shown burst is not repeated');

clearClusterSnapshot(store);
shown = [];
assert(
    (await runClusterAlertCheck({ ...deps, hidden: true, fetchClusters: async () => [big('a', 8, 1)] })) === 'shown',
    'growth notifies',
);
assert(
    (await runClusterAlertCheck({ ...deps, hidden: true, fetchClusters: async () => [big('a', 8, 0.01)] })) ===
        'no-new-hits',
    'a settled giant goes quiet',
);
assert(loadClusterSnapshot(store)['a'] === undefined, 'a settled cluster leaves the baseline');

clearClusterSnapshot(store);
shown = [];
assert(
    (await runClusterAlertCheck({ ...deps, hidden: true, now: late, quietHours: quietOn })) === 'quiet',
    'quiet hours defer',
);
assert(shownCount() === 0, 'nothing is shown during quiet hours');
assert(loadClusterSnapshot(store)['a'] === undefined, 'quiet hours keep the burst pending');

let fetches = 0;
const counting = {
    ...deps,
    fetchClusters: async () => {
        fetches += 1;
        return [big('a', 6, 1)];
    },
};
assert(
    (await runClusterAlertCheck({ ...counting, hidden: true, permission: 'denied' })) === 'blocked',
    'a denial blocks the check',
);
assert(fetches === 0, 'a blocked check never fetches clusters');

assert(
    (await runClusterAlertCheck({
        ...deps,
        hidden: true,
        fetchClusters: async () => {
            throw new Error('offline');
        },
    })) === 'failed',
    'a failed fetch is reported, not thrown',
);

console.log('ok: cluster-break predicate, payload, and check flow');
