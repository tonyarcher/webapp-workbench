import { test, expect } from '@playwright/test';

/**
 * The watch view patches its existing viewport instead of rebuilding it. A
 * redundant property assignment used to make the viewport reapply startIndex
 * and snap back to clip one after every sidebar jump. Reproduce the real user
 * path against the built app: open the list, pick a clip, confirm it stays.
 */
test('picking a clip in the sidebar keeps that clip on screen', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem(
            'cs-session',
            JSON.stringify({
                version: 1,
                items: [
                    { id: '111111', url: 'https://www.tiktok.com/@a/video/111111', provider: 'tiktok' },
                    { id: '222222', url: 'https://www.tiktok.com/@b/video/222222', provider: 'tiktok' },
                    { id: '333333', url: 'https://www.tiktok.com/@c/video/333333', provider: 'tiktok' },
                ],
                skipped: [],
                activeIndex: 0,
                maxSeen: 0,
            }),
        );
    });
    await page.route(/tiktok\.com|meta\/\d+/, (route) => route.abort());
    await page.goto('/');

    const watch = page.locator('cs-watch-view').first();
    await expect(watch).toBeAttached();
    await watch.locator('.rail-toggle').click();
    await watch.locator('cs-progress-sidebar button.row-button').nth(2).click();

    const state = async (): Promise<{ active: number; scrollTop: number; label: number }> =>
        page.evaluate(() => {
            const watchView = document.querySelector('cs-app-shell')?.shadowRoot?.querySelector('cs-watch-view');
            const viewport = watchView?.shadowRoot?.querySelector('vsc-scroll-viewport') as any;
            const scroller = viewport?.shadowRoot?.querySelector('.scroll-viewport') as HTMLElement | null;
            const sidebar = watchView?.shadowRoot?.querySelector('cs-progress-sidebar') as any;
            return {
                active: viewport?.activeIndex ?? -1,
                scrollTop: scroller?.scrollTop ?? -1,
                label: sidebar?.activeIndex ?? -1,
            };
        });

    // Give the debounced progress save and any in-flight oEmbed probe time to
    // finish: the bug was a delayed snap back to slide zero, not an immediate one.
    const SETTLE_MS = 700;
    await page.waitForTimeout(SETTLE_MS);
    const result = await state();
    expect(result.active, 'viewport stays on the clicked clip').toBe(2);
    expect(result.scrollTop, 'the scroller did not snap back').toBeGreaterThan(0);
    expect(result.label, 'sidebar agrees with the viewport').toBe(2);
});
