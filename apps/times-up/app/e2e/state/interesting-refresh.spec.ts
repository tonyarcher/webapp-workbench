import { test, expect } from '@playwright/test';

const SETTLE_DELAY_MS = 50;
const SECOND_ROW = 1;
const THIRD_ROW = 2;
const FOURTH_ROW = 3;
const TOP_ROW_INDEXES = [SECOND_ROW, THIRD_ROW, FOURTH_ROW] as const;
const MAX_REFRESH_BATCHES = 4;
const REFRESH_WAIT_MS = 1000;
const HOT_SCORE_BASE = 100;
const MINUTE_IN_MS = 60_000;
const STORY_TITLE_CYCLE = 7;
const AUTH_TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;

/**
 * Opening the ✨ Interesting row while a folder refresh is in
 * flight must not loop. The Interesting view fetches one bounded newest
 * batch and replaces the list; a refresh finishes by resetting the list. If
 * the two resets feed each other the tab never yields.
 */
test('the Interesting view settles while a refresh finishes', async ({ page }) => {
    await page.addInitScript(
        ({ millisecondsPerSecond, tokenTtlSeconds }) => {
            const b64 = (obj: unknown) => btoa(JSON.stringify(obj));
            const exp = Math.floor(Date.now() / millisecondsPerSecond) + tokenTtlSeconds;
            const token = `${b64({ alg: 'RS256' })}.${b64({ exp, preferred_username: 'tester' })}.sig`;
            localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
            localStorage.setItem('times-up:interesting-shadow', JSON.stringify({ f1: true }));
            localStorage.setItem('times-up:word-map', JSON.stringify({ rust: 4 }));
        },
        { millisecondsPerSecond: MILLISECONDS_PER_SECOND, tokenTtlSeconds: AUTH_TOKEN_TTL_SECONDS },
    );

    const now = Date.now();
    const articles = Array.from({ length: 60 }, (_, i) => ({
        id: `a${i}`,
        feedId: 'feed1',
        guid: `g${i}`,
        title: i % STORY_TITLE_CYCLE === 0 ? `Rust Story ${i}` : `Zebra Story ${i}`,
        link: `https://example.com/${i}`,
        summary: 'body',
        published: now - i * MINUTE_IN_MS,
        fetchedAt: now,
        hot: HOT_SCORE_BASE - i,
        popularity: 1,
        engagement: 1,
        read: 0,
        starred: false,
    }));

    await page.route('**/api/library/folders', (route) =>
        route.fulfill({
            status: 200,
            body: JSON.stringify({ folders: [{ id: 'f1', title: 'Folder', sortOrder: 0 }] }),
        }),
    );
    await page.route('**/api/library/feeds', (route) =>
        route.fulfill({
            status: 200,
            body: JSON.stringify({
                feeds: [
                    {
                        id: 'feed1',
                        title: 'Feed One',
                        url: 'https://example.com/feed',
                        siteUrl: 'https://example.com',
                        folderIds: ['f1'],
                        unread: 60,
                        addedAt: now,
                        lastFetchedAt: now,
                    },
                ],
            }),
        }),
    );
    await page.route('**/api/library/counts', (route) =>
        route.fulfill({ status: 200, body: JSON.stringify({ counts: { feed1: 60 } }) }),
    );
    // The ✨ view asks the aggregate home endpoint for its one bounded batch;
    // the folder's own page loads use the paginated articles route. The server
    // ranks with the learned word map (`rust: 4`), so the stub returns only
    // the matching Rust stories to stand in for that server-side ranking.
    const ranked = articles.filter((_, index) => index % STORY_TITLE_CYCLE === 0);
    let interestingRequests = 0;
    await page.route('**/api/articles/home', (route) => {
        interestingRequests += 1;
        return route.fulfill({
            status: 200,
            body: JSON.stringify({
                generatedAt: now,
                sections: [{ folderId: 'f1', title: 'Folder', matched: ranked.length, articles: ranked }],
            }),
        });
    });
    await page.route('**/api/articles?**', (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('q') === 'is:starred') {
            return route.fulfill({ status: 200, body: JSON.stringify({ items: [] }) });
        }
        return route.fulfill({ status: 200, body: JSON.stringify({ items: articles }) });
    });

    let releaseSync!: () => void;
    const syncGate = new Promise<void>((resolve) => {
        releaseSync = resolve;
    });
    await page.route('**/api/sync', async (route) => {
        await syncGate;
        await route.fulfill({ status: 200, body: JSON.stringify({ queued: 1 }) });
    });

    await page.goto('/#/folder/f1');
    await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
    await expect(page.getByText('Zebra Story 1', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.getByRole('button', { name: 'Refreshing' })).toBeVisible();

    const before = interestingRequests;
    await page.getByRole('button', { name: 'Interesting in Folder' }).click();

    releaseSync();

    // Ranking, not source order: the stubbed hot order puts Zebra Story 1
    // second, while the learned word map (`rust: 4`) puts Rust titles first.
    // Asserting row 0 would not discriminate, because Rust Story 0 is also
    // first in the unfiltered list.
    const rows = page.locator('.row');
    await expect
        .poll(async () => {
            const texts = await Promise.all(TOP_ROW_INDEXES.map((index) => rows.nth(index).textContent()));
            return texts.join(' ');
        })
        .toContain('Rust Story');

    // A settle is the view's batch plus the refresh's trailing reset: two,
    // never a stream. The lower bound fails if the view silently stops
    // fetching; before the fix the tab never yielded, so the liveness probe
    // below is the real freeze detector.
    await expect(page.getByRole('button', { name: 'Refreshing' })).toBeHidden({
        timeout: REFRESH_WAIT_MS,
    });
    const batches = interestingRequests - before;
    expect(batches).toBeGreaterThanOrEqual(1);
    expect(batches).toBeLessThan(MAX_REFRESH_BATCHES);

    // The tab must still answer: a blocked main thread never runs this.
    const alive = await page.evaluate(
        (settleDelayMs) => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), settleDelayMs)),
        SETTLE_DELAY_MS,
    );
    expect(alive).toBe(true);
});
