// VIEW4 smoke: deterministic NEED ranking score from learned metadata only.
import { assert } from '../smoke-assert';
import { needScore } from '../../src/services/discover/ranking';

const ONE_HOUR_MS = 3_600_000;
const ONE_MINUTE_MS = 60_000;
const SIX_DAYS = 6;

const now = 1_700_000_000_000;
const strong = needScore({
    unread: true,
    affinity: 20,
    clusterGrowth: 3,
    worthy: 0.9,
    interest: 0.9,
    publishedMs: now - ONE_MINUTE_MS,
    nowMs: now,
});
const weak = needScore({
    unread: false,
    affinity: 0,
    clusterGrowth: 0,
    worthy: 0.1,
    interest: 0.1,
    publishedMs: now - SIX_DAYS * 24 * ONE_HOUR_MS,
    nowMs: now,
});
assert(strong > weak, 'fresh unread high-signal article scores above stale weak read article');
assert(strong >= 0 && strong <= 1, 'need score is bounded');
assert(
    strong ===
        needScore({
            unread: true,
            affinity: 20,
            clusterGrowth: 3,
            worthy: 0.9,
            interest: 0.9,
            publishedMs: now - ONE_MINUTE_MS,
            nowMs: now,
        }),
    'need score is deterministic',
);
const base = needScore({
    unread: true,
    affinity: 0,
    clusterGrowth: 0,
    worthy: 0.5,
    interest: 0.5,
    publishedMs: now - ONE_HOUR_MS,
    nowMs: now,
});
assert(
    needScore({
        unread: false,
        affinity: 0,
        clusterGrowth: 0,
        worthy: 0.5,
        interest: 0.5,
        publishedMs: now - ONE_HOUR_MS,
        nowMs: now,
    }) < base,
    'unread signal increases need score',
);

console.log('ok: need score');
