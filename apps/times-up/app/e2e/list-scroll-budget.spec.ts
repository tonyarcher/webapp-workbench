import { test, expect } from '@playwright/test';

/**
 * Sustained-scroll budget (H2): scrolling a 2,000-article library must keep
 * the virtualized window mounted-count bounded and produce no long tasks
 * beyond a generous ceiling. Counts, not FPS, so CI stays deterministic.
 */
const TOTAL = 2000;

function fixtureArticles() {
    return Array.from({ length: TOTAL }, (_, i) => ({
        id: `budget-${i}`,
        feedId: 'feed-budget',
        guid: `g${i}`,
        title: `Budget article ${i}`,
        link: `https://example.com/story-${i}`,
        published: 1_700_000_000_000 - i * 1000,
        fetchedAt: 1_700_000_000_000,
        read: 0,
        starred: false,
        popularity: 1,
        hot: 0.5,
    }));
}

test('sustained scroll keeps mounted rows and long tasks within budget', async ({ page }) => {
    const now = Date.now();
    await page.addInitScript(() => {
        const b64 = (obj: unknown) => btoa(JSON.stringify(obj));
        const exp = Math.floor(Date.now() / 1000) + 3600;
        const token = `${b64({ alg: 'RS256' })}.${b64({ exp, preferred_username: 'tester' })}.sig`;
        localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
        const w = window as unknown as { __longtasks: number[] };
        w.__longtasks = [];
        try {
            new PerformanceObserver((list) => {
                for (const e of list.getEntries()) w.__longtasks.push(Math.round(e.duration));
            }).observe({ entryTypes: ['longtask'] });
        } catch {
            // Longtask observer unsupported: the mounted-row bound still applies.
        }
    });

    const articles = fixtureArticles();
    await page.route('**/api/library/folders', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ folders: [{ id: 'f1', title: 'Tech', sortOrder: 0, createdAt: now }] }),
        }),
    );
    await page.route('**/api/library/feeds', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                feeds: [
                    {
                        id: 'feed-budget',
                        title: 'Budget Feed',
                        url: 'https://example.com/feed',
                        folderIds: ['f1'],
                        unread: TOTAL,
                        addedAt: now,
                    },
                ],
            }),
        }),
    );
    await page.route('**/api/library/counts', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{"counts":{}}' }),
    );
    await page.route('**/api/articles?**', (route) => {
        const url = new URL(route.request().url());
        const limit = Number(url.searchParams.get('limit') ?? 50) || 50;
        const cursor = url.searchParams.get('cursor');
        const start = cursor ? Number(cursor) || 0 : 0;
        const slice = articles.slice(start, start + limit);
        const nextCursor = start + limit < articles.length ? String(start + limit) : undefined;
        return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(nextCursor ? { items: slice, nextCursor } : { items: slice }),
        });
    });

    await page.goto('/');
    await expect(page.locator('.title-open').first()).toBeVisible({ timeout: 15000 });

    const metrics = await page.evaluate(async () => {
        const hosts: Element[] = [];
        const stack: (Document | ShadowRoot)[] = [document];
        while (stack.length) {
            const root = stack.pop() as Document | ShadowRoot;
            for (const el of root.querySelectorAll('*')) {
                if (el.tagName === 'ARTICLE-LIST') hosts.push(el);
                if (el.shadowRoot) stack.push(el.shadowRoot);
            }
        }
        const host = hosts[0];
        const scroller = host?.shadowRoot?.querySelector<HTMLElement>('.scroll');
        if (!host?.shadowRoot || !scroller) return { error: 'no virtualizer scroller' };
        const mounted = () => host.shadowRoot?.querySelectorAll('.row').length ?? 0;
        const mountedBefore = mounted();
        const start = performance.now();
        await new Promise<void>((resolve) => {
            const step = () => {
                scroller.scrollTop = Math.min(scroller.scrollTop + 1200, scroller.scrollHeight - scroller.clientHeight);
                if (performance.now() - start < 2500) requestAnimationFrame(step);
                else resolve();
            };
            requestAnimationFrame(step);
        });
        await new Promise((r) => setTimeout(r, 400));
        const w = window as unknown as { __longtasks: number[] };
        return {
            mountedBefore,
            mountedAfter: mounted(),
            scrollTop: Math.round(scroller.scrollTop),
            longtasks: w.__longtasks ?? [],
        };
    });

    expect(metrics.error).toBeUndefined();
    expect(metrics.mountedAfter).toBeGreaterThan(0);
    expect(metrics.mountedAfter).toBeLessThanOrEqual(40);
    expect(metrics.scrollTop ?? 0).toBeGreaterThan(1000);
    const longtasks = metrics.longtasks ?? [];
    expect(longtasks.length).toBeLessThanOrEqual(6);
    expect(longtasks.length ? Math.max(...longtasks) : 0).toBeLessThanOrEqual(250);
});
