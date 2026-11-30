import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

/**
 * The fediverse sign-in control, shown only when the API offers it. The API is
 * stubbed at the network: no user-api runs behind the Vite dev proxy in e2e.
 * The control posts to `external/fediverse/start` and follows the returned
 * authorize URL, so this spec never submits — following it would leave the app.
 */

async function stubApi(page: Page, fediverseEnabled: boolean): Promise<void> {
    await page.route('**/user-api/healthz', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }),
    );
    await page.route('**/user-api/csrf', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{"csrf":"test-csrf"}' }),
    );
    await page.route('**/user-api/me', (route) =>
        route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
    );
    await page.route('**/user-api/external/fediverse/config', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: fediverseEnabled ? '{"enabled":true}' : '{"enabled":false}',
        }),
    );
}

test('the fediverse control appears when the API offers it', async ({ page }) => {
    await stubApi(page, true);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const instance = page.getByLabel('Instance');
    await expect(instance).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with fediverse' })).toBeVisible();
    // Keyboard path: the field takes focus and accepts typing.
    await instance.focus();
    await expect(instance).toBeFocused();
    await instance.pressSequentially('mastodon.social');
    await expect(instance).toHaveValue('mastodon.social');
    const violations = await new AxeBuilder({ page }).analyze();
    expect(violations.violations.map((v) => v.id)).toEqual([]);
});

test('no fediverse control when the API does not offer it', async ({ page }) => {
    await stubApi(page, false);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.getByLabel('Instance')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continue with fediverse' })).toHaveCount(0);
});
