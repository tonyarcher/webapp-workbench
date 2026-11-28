import './test-setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/interests-settings/interests-settings';
import type { InterestsSettings } from '../src/web-components/interests-settings/interests-settings';

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('timed out waiting for interests settings');
}

describe('interests settings source split', function () {
    this.timeout(5000);
    const originalFetch = globalThis.fetch;
    let view: InterestsSettings;

    beforeEach(() => {
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({ access: 't', refresh: 'r', exp: Math.floor(Date.now() / 1000) + 3600 }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith('/interests/sources')) {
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
                ]);
            }
            if (url.endsWith('/interests/lane')) return json({ builtAt: 1, rows: [] });
            if (url.endsWith('/interests')) {
                return json([
                    {
                        id: 'i1',
                        kind: 'TOPIC',
                        label: 'Grid storage',
                        key: 'grid storage',
                        weight: 1,
                        origin: 'import',
                        enabled: true,
                    },
                    {
                        id: 'i2',
                        kind: 'SOURCE',
                        label: 'Reuters',
                        key: 'reuters',
                        weight: 0.5,
                        origin: 'import',
                        enabled: true,
                    },
                ]);
            }
            return json({});
        };
        view = document.createElement('interests-settings') as InterestsSettings;
        document.body.appendChild(view);
    });

    afterEach(() => {
        view.remove();
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
    });

    it('renders source profiles separately from weighted interests', async () => {
        await waitFor(() => view.shadowRoot?.textContent?.includes('Sources (1)') ?? false);
        const root = view.shadowRoot!;
        expect(root.querySelector('h3')?.textContent).to.contain('Topics & sources');
        expect(root.querySelectorAll('.interest').length).to.equal(1);
        expect(root.querySelector('.interest')?.textContent).to.contain('Grid storage');
        expect(root.querySelector('.interest')?.textContent).not.to.contain('Reuters');
        expect(root.querySelectorAll('.source-profile').length).to.equal(1);
        expect(root.querySelector('.source-profile')?.textContent).to.contain('Reuters');
        expect(root.querySelector('.source-profile')?.textContent).to.contain('Not resolved yet');
    });
});
