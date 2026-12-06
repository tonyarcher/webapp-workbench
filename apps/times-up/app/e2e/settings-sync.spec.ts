import { test, expect } from '@playwright/test';

const AUTH_TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;

/**
 * Account settings follow the reader across devices: on sign-in the app
 * pulls the server map over local defaults, so a phone and a desktop agree.
 */
test('the server settings map orders the sidebar on boot', async ({ page }) => {
    await page.addInitScript(
        ({ millisecondsPerSecond, tokenTtlSeconds }) => {
            const b64 = (obj: unknown) => btoa(JSON.stringify(obj));
            const exp = Math.floor(Date.now() / millisecondsPerSecond) + tokenTtlSeconds;
            const token = `${b64({ alg: 'RS256' })}.${b64({ exp, preferred_username: 'tester' })}.sig`;
            localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
        },
        { millisecondsPerSecond: MILLISECONDS_PER_SECOND, tokenTtlSeconds: AUTH_TOKEN_TTL_SECONDS },
    );
    const now = Date.now();
    await page.route('**/api/library/folders', (route) =>
        route.fulfill({
            status: 200,
            body: JSON.stringify({ folders: [{ id: 'f1', title: 'Tech', sortOrder: 0, createdAt: now }] }),
        }),
    );
    await page.route('**/api/library/feeds', (route) => route.fulfill({ status: 200, body: '{"feeds":[]}' }));
    await page.route('**/api/library/counts', (route) => route.fulfill({ status: 200, body: '{"counts":{}}' }));
    await page.route('**/api/articles?**', (route) => route.fulfill({ status: 200, body: '{"items":[]}' }));
    // Local default would pin All first; the account map says Today first.
    await page.route('**/api/settings*', (route) =>
        route.fulfill({
            status: 200,
            body: JSON.stringify({
                settings: {
                    'views-order': [
                        'today',
                        'all',
                        'alerts',
                        'frontpage',
                        'brief',
                        'focus',
                        'saved',
                        'listen',
                        'backgrounder',
                        'boards',
                        'coverage',
                    ],
                },
            }),
        }),
    );

    await page.goto('/');
    const nav = page.locator('source-list .nav');
    await expect(nav.locator('.item').first()).toContainText('Today');
    await expect(nav.locator('.item').nth(1)).toContainText('All');
});
