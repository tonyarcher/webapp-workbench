import { expect, test } from '@playwright/test';

const MAX_BADGE_COUNT = 3;
const READ_ITEM_THRESHOLD = 3;
const MINUTE_IN_MS = 60_000;
const AUTH_TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const HOT_BASE = 10;

/**
 * Interesting is a subset of All: its badge must never be larger than the
 * unread total beside All, even when the ranking batch contains read rows.
 */
test('the Interesting badge never exceeds the All unread badge', async ({ page }) => {
    await page.addInitScript(
        ({ millisecondsPerSecond, tokenTtlSeconds }) => {
            const b64 = (obj: unknown) => btoa(JSON.stringify(obj));
            const exp = Math.floor(Date.now() / millisecondsPerSecond) + tokenTtlSeconds;
            const token = `${b64({ alg: 'RS256' })}.${b64({ exp, preferred_username: 'tester' })}.sig`;
            localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
            localStorage.setItem('times-up:interesting-shadow', JSON.stringify({ f1: true }));
            localStorage.setItem('times-up:word-map', JSON.stringify({ rust: 8 }));
            localStorage.removeItem('times-up:interesting-counts');
        },
        { millisecondsPerSecond: MILLISECONDS_PER_SECOND, tokenTtlSeconds: AUTH_TOKEN_TTL_SECONDS },
    );

    const now = Date.now();
    await page.route('**/api/library/folders', (route) =>
        route.fulfill({
            status: 200,
            body: '{"folders":[{"id":"f1","title":"Tech","sortOrder":0}],"savedSearches":[]}',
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
                        folderIds: ['f1'],
                        unread: 3,
                        addedAt: now,
                    },
                ],
            }),
        }),
    );
    await page.route('**/api/library/counts', (route) =>
        route.fulfill({ status: 200, body: '{"counts":{"feed1":3}}' }),
    );
    // Ten matching stories, but only three unread. The count refresh fetches
    // the whole batch for ranking; the badge must still count three.
    const articles = Array.from({ length: 10 }, (_, i) => ({
        id: `a${i}`,
        feedId: 'feed1',
        guid: `g${i}`,
        title: `Rust Story ${i}`,
        link: `https://example.com/${i}`,
        summary: 'body',
        published: now - i * MINUTE_IN_MS,
        fetchedAt: now,
        hot: HOT_BASE - i,
        popularity: 1,
        engagement: 1,
        read: i < READ_ITEM_THRESHOLD ? 0 : 1,
        starred: false,
    }));
    await page.route('**/api/articles/home', (route) =>
        route.fulfill({
            status: 200,
            body: JSON.stringify({
                generatedAt: now,
                sections: [
                    {
                        folderId: 'f1',
                        title: 'Tech',
                        matched: READ_ITEM_THRESHOLD,
                        articles: articles.slice(0, READ_ITEM_THRESHOLD),
                    },
                ],
            }),
        }),
    );
    await page.route('**/api/articles/home', (route) =>
        route.fulfill({
            status: 200,
            body: JSON.stringify({
                generatedAt: now,
                sections: [
                    {
                        folderId: 'f1',
                        title: 'Tech',
                        matched: READ_ITEM_THRESHOLD,
                        articles: articles.slice(0, READ_ITEM_THRESHOLD),
                    },
                ],
            }),
        }),
    );
    await page.route('**/api/articles?**', (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('q') === 'is:starred') {
            return route.fulfill({ status: 200, body: '{"items":[]}' });
        }
        return route.fulfill({ status: 200, body: JSON.stringify({ items: articles }) });
    });

    await page.goto('/');
    const allBadge = page.locator('source-list .item.active .badge').first();
    await expect(allBadge).toHaveText('3');
    const interestingBadge = page.locator('source-list .item[data-interesting-id="f1"] .badge');
    await expect(interestingBadge).toBeVisible({ timeout: 8000 });
    const interesting = Number(await interestingBadge.textContent());
    expect(interesting).toBeGreaterThan(0);
    expect(interesting).toBeLessThanOrEqual(MAX_BADGE_COUNT);
});
