import './test-setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/sources-settings/sources-settings';
import type { SourcesSettings } from '../src/web-components/sources-settings/sources-settings';

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('timed out waiting for sources settings');
}

describe('sources settings', function () {
    this.timeout(5000);
    const originalFetch = globalThis.fetch;
    let view: SourcesSettings;
    let approved = false;
    let approvalBody: Record<string, unknown> | null = null;

    beforeEach(() => {
        approved = false;
        approvalBody = null;
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({ access: 't', refresh: 'r', exp: Math.floor(Date.now() / 1000) + 3600 }),
        );
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.endsWith('/interests/sources/s1/candidates')) {
                return json({
                    label: 'Reuters',
                    host: 'reuters.com',
                    feeds: [
                        {
                            url: 'https://reuters.com/feed',
                            title: 'Reuters feed',
                            type: 'rss',
                            confidence: 0.9,
                            recentTitles: ['One'],
                            lastPublished: 123,
                        },
                    ],
                });
            }
            if (url.endsWith('/interests/sources/s1/approve')) {
                approvalBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
                approved = true;
                return json({ feedId: 'f1', addedFeeds: 1, addedFolders: 1, subscribedFeeds: 1 });
            }
            if (url.endsWith('/interests/sources')) {
                return json([
                    {
                        id: 's1',
                        label: 'Reuters',
                        key: 'reuters',
                        host: 'reuters.com',
                        feedId: approved ? 'f1' : null,
                        resolved: true,
                        validated: approved,
                        confidence: approved ? 0.9 : 0.7,
                    },
                    {
                        id: 's2',
                        label: 'BBC',
                        key: 'bbc',
                        host: 'bbc.com',
                        feedId: 'f2',
                        resolved: true,
                        validated: true,
                        confidence: 0.9,
                    },
                ]);
            }
            return json({});
        };
        view = document.createElement('sources-settings') as SourcesSettings;
        document.body.appendChild(view);
    });

    afterEach(() => {
        view.remove();
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
    });

    it('renders a separate source list with profile status', async () => {
        await waitFor(() => view.shadowRoot?.textContent?.includes('Your sources (2)') ?? false);
        const root = view.shadowRoot!;
        expect(root.querySelector('h3')?.textContent).to.equal('Sources');
        expect(root.querySelectorAll('.source-row').length).to.equal(2);
        expect(root.querySelectorAll('.source-row')[0]?.textContent).to.contain('Reuters');
        expect(root.querySelectorAll('.source-row')[0]?.textContent).to.contain('Publisher resolved');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('BBC');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('Feed linked');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('bbc.com');
        expect(root.querySelector('.interest')).to.equal(null);
    });

    it('discovers feeds and subscribes only after explicit approval', async () => {
        await waitFor(() => view.shadowRoot?.textContent?.includes('Your sources (2)') ?? false);
        const root = view.shadowRoot!;
        const find = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent?.trim() === 'Find feeds',
        );
        expect(find).to.not.equal(undefined);
        find!.click();
        await waitFor(() => root.textContent?.includes('Reuters feed') ?? false);

        const radio = root.querySelector<HTMLInputElement>('input[type="radio"]')!;
        radio.click();
        const folder = root.querySelector<HTMLInputElement>('input[type="text"]')!;
        folder.value = 'News';
        folder.dispatchEvent(new Event('input'));
        await view.updateComplete;
        const subscribe = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent?.trim() === 'Subscribe selected',
        );
        expect(subscribe).to.not.equal(undefined);
        subscribe!.click();
        await waitFor(() => view.shadowRoot?.textContent?.includes('Subscribed to Reuters') ?? false);

        expect(approvalBody).to.deep.equal({
            feedUrl: 'https://reuters.com/feed',
            title: 'Reuters feed',
            folder: 'News',
            confirm: 'approve',
        });
        expect(view.shadowRoot?.querySelectorAll('.source-row')[0]?.textContent).to.contain('Feed linked');
    });
});
