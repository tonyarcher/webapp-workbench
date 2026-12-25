import { test, expect, type Page } from '@playwright/test';

const EXPANDED_SIDEBAR_MIN_WIDTH = 100;
const RESIZE_SETTLE_DELAY_MS = 250;
const COLLAPSED_SIDEBAR_WIDTH = 32;
const MOBILE_VIEWPORT_HEIGHT = 600;
const MOBILE_VIEWPORT_WIDTH = 390;
const AUTH_TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const LAYOUT_MARGIN_PX = 4;

/** Narrow screens must keep popouts inside the viewport and give the reader
 *  the full width instead of a fixed sidebar. */
async function seed(page: Page, folders: unknown[], feeds: unknown[]) {
    await page.addInitScript(
        ({ millisecondsPerSecond, tokenTtlSeconds }) => {
            const b64 = (obj: unknown) => btoa(JSON.stringify(obj));
            const exp = Math.floor(Date.now() / millisecondsPerSecond) + tokenTtlSeconds;
            const token = `${b64({ alg: 'RS256' })}.${b64({ exp, preferred_username: 'tester' })}.sig`;
            localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
        },
        { millisecondsPerSecond: MILLISECONDS_PER_SECOND, tokenTtlSeconds: AUTH_TOKEN_TTL_SECONDS },
    );
    await page.route('**/api/library/folders', (route) =>
        route.fulfill({ status: 200, body: JSON.stringify({ folders, savedSearches: [] }) }),
    );
    await page.route('**/api/library/feeds', (route) =>
        route.fulfill({ status: 200, body: JSON.stringify({ feeds }) }),
    );
    await page.route('**/api/library/counts', (route) => route.fulfill({ status: 200, body: '{"counts":{}}' }));
    await page.route('**/api/articles?**', (route) => route.fulfill({ status: 200, body: '{"items":[]}' }));
}

test('folder popover stays inside a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    const folders = Array.from({ length: 12 }, (_, i) => ({
        id: `f${i}`,
        title: `Folder ${i}`,
        sortOrder: i,
        createdAt: i,
    }));
    const feeds = [
        { id: 'fd1', title: 'Feed One', url: 'https://example.com/1', folderIds: ['f0'], unread: 1, addedAt: 1 },
    ];
    await seed(page, folders, feeds);
    await page.goto('/#/settings/organize');

    await page.getByRole('button', { name: 'Folders for Feed One' }).first().click();
    const box = await page.locator('organize-view').evaluate((el) => {
        const node = el.shadowRoot?.querySelector<HTMLElement>('.folders-popover');
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return { open: node.matches(':popover-open'), x: r.x, y: r.y, right: r.right, bottom: r.bottom };
    });
    expect(box?.open).toBe(true);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.right).toBeLessThanOrEqual(MOBILE_VIEWPORT_WIDTH);
    expect(box!.bottom).toBeLessThanOrEqual(MOBILE_VIEWPORT_HEIGHT);
});

test('narrow layout gives the reader the full width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const oneFeed = [
        { id: 'fd1', title: 'Feed One', url: 'https://example.com/1', folderIds: [], unread: 1, addedAt: 1 },
    ];
    await seed(page, [], oneFeed);
    await page.goto('/');
    await page.locator('source-list').waitFor();
    const widths = await page.locator('app-shell').evaluate((shell) => {
        const root = shell.shadowRoot!;
        const sidebar = root.querySelector('source-list')!.getBoundingClientRect();
        const main = root.querySelector('.layout main')!.getBoundingClientRect();
        return { sidebar: sidebar.width, main: main.width, viewport: window.innerWidth };
    });
    expect(widths.sidebar).toBeLessThanOrEqual(COLLAPSED_SIDEBAR_WIDTH);
    expect(widths.main).toBeGreaterThan(widths.viewport - (COLLAPSED_SIDEBAR_WIDTH + LAYOUT_MARGIN_PX));

    // The sidebar expands as an overlay when hovered, without pushing main.
    await page.locator('source-list').hover();
    await expect
        .poll(
            () =>
                page.locator('app-shell').evaluate((shell) => {
                    const root = shell.shadowRoot!;
                    return root.querySelector('source-list')!.getBoundingClientRect().width;
                }),
            { timeout: RESIZE_SETTLE_DELAY_MS },
        )
        .toBeGreaterThan(EXPANDED_SIDEBAR_MIN_WIDTH);
    const hovered = await page.locator('app-shell').evaluate((shell) => {
        const root = shell.shadowRoot!;
        return {
            sidebar: root.querySelector('source-list')!.getBoundingClientRect().width,
            main: root.querySelector('.layout main')!.getBoundingClientRect().width,
        };
    });
    expect(hovered.sidebar).toBeGreaterThan(EXPANDED_SIDEBAR_MIN_WIDTH);
    expect(hovered.main).toBeGreaterThan(widths.viewport - 24);
});
