import { test, expect, type Page, type Locator } from '@playwright/test';

const AUTH_TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const MENU_Y_OFFSET_PX = 80;
const MENU_Y_TOLERANCE_PX = 8;
const MENU_X_TOLERANCE_PX = 8;

/**
 * The square-with-chevron buttons on sidebar rows are context menus. They
 * must open as anchored popouts in the top layer, not as more rows in the
 * left list, and must close again when dismissed.
 */
const popover = (page: Page, tag: string) =>
    page.locator(`source-list ${tag}`).evaluate((el) => {
        const node = el.shadowRoot?.querySelector<HTMLElement>('.menu');
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        return { open: node.matches(':popover-open'), x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });

async function anchorCheck(page: Page, tag: string, trigger: Locator) {
    const button = await trigger.boundingBox();
    const menu = await popover(page, tag);
    expect(menu?.open, `${tag} open`).toBe(true);
    expect(menu!.x, `${tag} x vs button`).toBeGreaterThanOrEqual(button!.x - MENU_X_TOLERANCE_PX);
    // Anchored popouts open below, flip above, or clamp to the viewport when
    // the trigger is near its bottom. Any of those keeps the menu beside the
    // button; what must never happen is a menu far away or off screen.
    const anchored =
        menu!.y <= button!.y + MENU_Y_OFFSET_PX && menu!.y + menu!.height >= button!.y - MENU_Y_TOLERANCE_PX;
    expect(anchored, `${tag} anchored to button`).toBe(true);
    const viewportHeight = page.viewportSize()?.height ?? 0;
    expect(menu!.y, `${tag} inside viewport`).toBeGreaterThanOrEqual(0);
    expect(menu!.y + menu!.height, `${tag} fits viewport`).toBeLessThanOrEqual(viewportHeight);
}

test('sidebar context menus open as anchored popouts', async ({ page }) => {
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
            body: JSON.stringify({
                folders: [{ id: 'f1', title: 'Tech', sortOrder: 0, createdAt: now }],
                savedSearches: [
                    { id: 'ss1', title: 'Saved search', query: 'rust', scopeKind: 'all', createdAt: now, unread: 0 },
                ],
            }),
        }),
    );
    await page.route('**/api/library/feeds', (route) =>
        route.fulfill({
            status: 200,
            body: JSON.stringify({
                feeds: [
                    {
                        id: 'fd1',
                        title: 'Feed One',
                        url: 'https://example.com/one',
                        folderIds: ['f1'],
                        unread: 1,
                        addedAt: now,
                    },
                ],
            }),
        }),
    );
    await page.route('**/api/library/counts', (route) => route.fulfill({ status: 200, body: '{"counts":{}}' }));
    await page.route('**/api/articles?**', (route) => route.fulfill({ status: 200, body: '{"items":[]}' }));

    await page.goto('/');
    // Folders start folded; expand Tech so its feed row is rendered.
    await page.getByRole('button', { name: 'Expand folder' }).click();

    const folder = page.locator('.item[data-folder-id="f1"] .menu-btn');
    await folder.click();
    await anchorCheck(page, 'folder-menu', folder);

    // Opening another menu closes the first one.
    const feed = page.locator('.feed-row[data-feed-id="fd1"] .menu-btn');
    await feed.click();
    await anchorCheck(page, 'feed-menu', feed);
    expect((await popover(page, 'folder-menu'))?.open).toBe(false);

    const today = page.getByRole('button', { name: 'Today options' });
    await today.click();
    await anchorCheck(page, 'today-menu', today);

    const feedList = page.getByRole('button', { name: 'Feed list options' });
    await feedList.click();
    await anchorCheck(page, 'feed-list-menu', feedList);
    // The feed-list popout covers the rows beneath it; dismiss it before
    // reaching the saved-search row it overlaps.
    await page.keyboard.press('Escape');
    expect((await popover(page, 'feed-list-menu'))?.open).toBe(false);

    const saved = page.locator('.item[data-saved-search-id="ss1"] .menu-btn');
    await saved.click();
    await anchorCheck(page, 'saved-search-menu', saved);

    // Escape dismisses the popout and the trigger can open it again.
    await page.keyboard.press('Escape');
    expect((await popover(page, 'saved-search-menu'))?.open).toBe(false);
    await saved.click();
    await anchorCheck(page, 'saved-search-menu', saved);
});
