import './test-setup';
import { expect } from '@esm-bundle/chai';
import {
    clearFeedTools,
    renderFeedTools,
    type FeedToolsHost,
} from '../src/web-components/organize-view/organize-feeds';

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('timed out');
}

describe('organize feed preview', function () {
    this.timeout(5000);
    const originalFetch = globalThis.fetch;
    let panel: HTMLElement;
    let statuses: string[];

    function mount(): void {
        panel.innerHTML = '';
        const host: FeedToolsHost = {
            status(text: string) {
                statuses.push(text);
            },
            async reload() {
                mount();
            },
        };
        panel.append(renderFeedTools(host));
    }

    beforeEach(() => {
        statuses = [];
        clearFeedTools();
        panel = document.createElement('div');
        document.body.append(panel);
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({ access: 't', refresh: 'r', exp: Math.floor(Date.now() / 1000) + 3600 }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/feeds/preview')) {
                return json({
                    url: 'https://example.com/feed',
                    title: 'Example',
                    itemCount: 3,
                    recentItems: [{ title: 'A', publishedAt: 1, link: 'https://example.com/a' }],
                    lastPublishedAt: 1,
                    averageIntervalHours: 24,
                    siteUrl: 'https://example.com',
                });
            }
            return json({});
        };
        mount();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        clearFeedTools();
        panel.remove();
    });

    it('preserves add-feed URL across preview reload', async () => {
        const input = panel.querySelector<HTMLInputElement>('input[data-add-url]');
        expect(input).to.exist;
        input!.value = 'https://example.com/feed';
        const previewBtn = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Preview');
        expect(previewBtn).to.exist;
        previewBtn!.click();
        await waitFor(() => panel.textContent?.includes('Example') ?? false);
        const after = panel.querySelector<HTMLInputElement>('input[data-add-url]');
        expect(after?.value).to.equal('https://example.com/feed');
        expect(panel.textContent).to.include('3 items');
    });
});
