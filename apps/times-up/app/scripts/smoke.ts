// Smoke suite for the reader app: `tsx scripts/smoke.ts` (part of `npm test`).
// Each phase lives in a sibling ./smoke-*.ts module and runs in the order below;
// every assertion prints `ok: ...` and a failure throws.
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { API_VERSION, API_VERSION_HEADER } from '../src/services/api';
import { assert } from './smoke-assert';

const SLOW_DELAY_MS = 1000;

(globalThis as Record<string, unknown>)['DOMParser'] = DOMParser;
(globalThis as Record<string, unknown>)['XMLSerializer'] = XMLSerializer;

// src/packages/data/query.ts gives cached queries a 5-minute gcTime. Disconnecting a
// QueryController unsubscribes its observer, which arms that timer, and a module
// that then clears the cache leaves the timer with no query to cancel it -- so
// the timer outlives the process's real work and holds the event loop open for
// the full 5 minutes. Measured: 274ms of assertions in a 301s process.
//
// Shorten gcTime before the phases run so any such timer expires immediately.
// Clearing the cache afterwards does not help: the query is already gone, so
// there is nothing left for clear(), cancelQueries() or destroy() to act on.
//
// The timer itself cannot be observed from here, so the guard below asserts the
// mechanism instead: a long-lived timer that is never cancelled is what hangs the
// process, and the phases must not arm one.
const { queryClient } = await import('../src/packages/data/query.js');
// setDefaultOptions replaces the whole defaults object rather than merging, so
// spread the existing query defaults and change only gcTime. Passing a bare
// { gcTime } would drop staleTime, refetchOnWindowFocus and retry, and the retry
// default is load-bearing: phases assert on first-try rejection then retry.
const queryDefaults = { ...queryClient.getDefaultOptions().queries };
queryClient.setDefaultOptions({ queries: { ...queryDefaults, gcTime: 1 } });

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const uncancelled = new Map<unknown, number>();

(globalThis as Record<string, unknown>)['setTimeout'] = (
    fn: (...a: unknown[]) => void,
    delay = 0,
    ...rest: unknown[]
): unknown => {
    // Under a second is ordinary test pacing; anything longer is what pins the
    // event loop open after the assertions finish.
    const tracked = delay > SLOW_DELAY_MS;
    const wrapped = (...args: unknown[]): void => {
        if (tracked) uncancelled.delete(handle);
        fn(...args);
    };
    const handle = realSetTimeout(wrapped, delay, ...rest);
    // A timer that fires is no longer holding the event loop open, so drop it
    // from the map as well as on clearTimeout.
    if (tracked) uncancelled.set(handle, delay);
    return handle;
};

(globalThis as Record<string, unknown>)['clearTimeout'] = (handle: unknown): void => {
    uncancelled.delete(handle);
    realClearTimeout(handle as Parameters<typeof realClearTimeout>[0]);
};

assert(API_VERSION_HEADER === 'X-Api-Version' && API_VERSION === '1', 'api version header');

await import('./feeds/smoke-feed.js');
await import('./content/smoke-image.js');
await import('./api/smoke-ai.js');
await import('./platform/smoke-sw.js');
await import('./platform/smoke-sw-updates.js');
await import('./feeds/smoke-snapshot.js');
await import('./platform/smoke-pagination.js');
await import('./views/smoke-article-list-budget.js');
await import('./storage/smoke-offline-fallback.js');
await import('./syncing/smoke-outbox.js');
await import('./syncing/smoke-article-builder.js');
await import('./syncing/smoke-beats.js');
await import('./reading/smoke-commands.js');
await import('./syncing/smoke-coalesce.js');
await import('./platform/smoke-settings.js');
await import('./feeds/smoke-mute.js');
await import('./feeds/smoke-keyword-bundles.js');
await import('./discover/smoke-hot-ranking.js');
await import('./syncing/smoke-mute-sync.js');
await import('./syncing/smoke-notes-sync.js');
await import('./content/smoke-reading-progress.js');
await import('./reading/smoke-focus-session.js');
await import('./platform/smoke-config.js');
await import('./api/smoke-api.js');
await import('./api/smoke-server-ai.js');
await import('./data/smoke-query.js');
await import('./syncing/smoke-fetch-races.js');
await import('./data/smoke-mutations.js');
await import('./data/smoke-refresh-cache.js');
await import('./views/smoke-article-list-load.js');
await import('./reading/smoke-palette.js');
await import('./platform/smoke-auth.js');
await import('./storage/smoke-storage-migration.js');
await import('./platform/smoke-toast.js');
await import('./data/smoke-router.js');
await import('./views/smoke-organize.js');
await import('./interests/smoke-interest-import-workbench.js');
await import('./discover/smoke-settings-search.js');
await import('./discover/smoke-language.js');
await import('./content/smoke-highlight-anchor.js');
await import('./reading/smoke-shortcuts.js');
await import('./brief/smoke-summary.js');
await import('./interests/smoke-interesting.js');
await import('./interests/smoke-interesting-badge.js');
await import('./interests/smoke-interesting-likes.js');
await import('./interests/smoke-learning-profile.js');
await import('./syncing/smoke-foreground.js');
await import('./rendering/smoke-rendering.js');
await import('./activitypub/smoke-activitypub.js');
await import('./atprotocol/smoke-atprotocol.js');
await import('./youtube/smoke-youtube.js');
await import('./reddit/smoke-reddit.js');
await import('./discover/smoke-search.js');
await import('./discover/smoke-similar.js');
await import('./brief/smoke-edition.js');
await import('./brief/smoke-brief-tiers.js');
await import('./data/smoke-router-guard.js');
await import('./views/smoke-sidebar.js');
await import('./views/smoke-article-panel.js');
await import('./content/smoke-body-load.js');
await import('./content/smoke-excerpts.js');
await import('./content/smoke-body-cache.js');
await import('./content/smoke-interesting-model.js');
await import('./export/smoke-provenance.js');
await import('./api/smoke-clusters.js');
await import('./alerts/smoke-alerts.js');
await import('./export/smoke-portable-export.js');
await import('./export/smoke-archive-import.js');
await import('./interests/smoke-interest-report.js');
await import('./content/smoke-content-quality.js');
await import('./export/smoke-stats-export.js');
await import('./export/smoke-highlights-export.js');
await import('./content/smoke-coverage-balance.js');
await import('./reading/smoke-reader-mode.js');
await import('./api/smoke-cluster-members.js');
await import('./feeds/smoke-dedup.js');
await import('./brief/smoke-brief-delta.js');
await import('./brief/smoke-brief-sections.js');
await import('./reading/smoke-priority-inbox.js');
await import('./reading/smoke-snooze.js');
await import('./api/smoke-mcp.js');
await import('./export/smoke-share.js');
await import('./export/smoke-share-target.js');
await import('./storage/smoke-usage.js');
await import('./storage/smoke-trends.js');
await import('./alerts/smoke-app-badge.js');
await import('./alerts/smoke-notifications.js');
await import('./alerts/smoke-quiet-hours.js');
await import('./briefing/smoke-briefing-schedule.js');
await import('./alerts/smoke-web-push.js');
await import('./syncing/smoke-settings-sync.js');
await import('./syncing/settings/smoke-settings-prune.js');
await import('./alerts/smoke-alert-notifications.js');
await import('./syncing/smoke-background-sync.js');
await import('./reading/smoke-catch-up.js');
await import('./discover/smoke-need-score.js');

// Without the gcTime override above, smoke-fetch-races leaves a 300s gc timer
// pending and this phase takes five minutes to finish. Assert the mechanism so
// the speedup cannot silently regress: no uncancelled long timer survives.
const stuck = [...uncancelled.values()];
assert(
    stuck.length === 0,
    stuck.length === 0
        ? 'no uncancelled long timer outlives the phases'
        : `uncancelled timers outlive the phases: ${stuck.map((d) => `${d}ms`).join(', ')}`,
);

console.log('\nAll parser smoke tests passed.');
