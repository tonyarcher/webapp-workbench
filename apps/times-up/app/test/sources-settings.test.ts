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

    beforeEach(() => {
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({ access: 't', refresh: 'r', exp: Math.floor(Date.now() / 1000) + 3600 }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            if (String(input).endsWith('/interests/sources')) {
                return json([
                    {
                        id: 's1',
                        label: 'Reuters',
                        key: 'reuters',
                        host: null,
                        feedId: null,
                        resolved: false,
                        validated: false,
                        confidence: 0,
                    },
                    {
                        id: 's2',
                        label: 'BBC',
                        key: 'bbc',
                        host: 'bbc.com',
                        feedId: 'f1',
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
        expect(root.querySelectorAll('.source-row')[0]?.textContent).to.contain('Not resolved yet');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('BBC');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('Feed linked');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('bbc.com');
        expect(root.querySelector('.interest')).to.equal(null);
    });
});
