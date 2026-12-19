import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/interests-settings/interests-settings';
import type { InterestsSettings } from '../../src/web-components/interests-settings/interests-settings';

const TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 20;
const TEST_DEADLINE_MS = 300000;

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + TEST_DEADLINE_MS;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error('timed out waiting for interests settings');
}

describe('interests settings', function () {
    const originalFetch = globalThis.fetch;
    let view: InterestsSettings;

    beforeEach(() => {
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
            }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith('/interests/lane')) {
                return json({
                    builtAt: 1,
                    rows: [
                        {
                            articleId: 'a2',
                            title: 'Promoted story',
                            score: 1,
                            reason: 'followed source: Reuters',
                            sourceLabel: 'Reuters',
                        },
                    ],
                });
            }
            if (url.endsWith('/interests/source-picks')) {
                return json([
                    { articleId: 'a1', title: 'Source story', sourceLabel: 'Reuters', score: 1, publishedAt: 1 },
                ]);
            }
            if (url.endsWith('/interests/wire-picks')) {
                return json([
                    {
                        id: 'w1',
                        title: 'Wire story',
                        url: 'https://news.example.com/story',
                        source: 'Wire',
                        interest: 'Energy',
                        publishedAt: 1,
                    },
                ]);
            }
            if (url.endsWith('/interests/import/report')) {
                return json({
                    imported: 0,
                    conflicts: [{ kind: 'TOPIC', key: 'energy', label: 'Local energy', reason: 'local edits' }],
                });
            }
            if (url.endsWith('/interests/report')) {
                return json({
                    version: 1,
                    generatedAt: 1,
                    rows: [
                        {
                            kind: 'TOPIC',
                            label: '<img src=x onerror=alert(1)>',
                            key: 'energy',
                            decision: 'accepted',
                            reason: 'import',
                            weight: 1,
                            host: null,
                            feedUrl: null,
                        },
                    ],
                });
            }
            if (url.endsWith('/interests/actions?limit=20')) {
                return json([
                    {
                        kind: 'promotion',
                        state: 'done',
                        processed: 2,
                        total: 10,
                        durationMs: 4,
                        createdAt: 1,
                        label: 'private-label',
                    },
                ]);
            }
            if (url.endsWith('/interests/sources')) {
                return json([
                    {
                        id: 'source-2',
                        label: 'Reuters',
                        key: 'reuters',
                        host: 'reuters.com',
                        feedId: null,
                        resolved: true,
                        validated: false,
                        confidence: 0.5,
                        skippedAt: 1,
                        skipReason: 'not relevant',
                    },
                ]);
            }
            if (url.endsWith('/articles/a1')) return json({ id: 'a1', title: 'Source story' });
            if (url.endsWith('/articles/a2')) return json({ id: 'a2', title: 'Promoted story' });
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

    it('opens a selected source article', async () => {
        await waitFor(() => view.shadowRoot?.textContent?.includes('From your sources (1)') ?? false);
        let opened = '';
        view.addEventListener('open-article', (event) => {
            opened = (event as CustomEvent<{ article: { id: string } }>).detail.article.id;
        });
        view.shadowRoot!.querySelector<HTMLButtonElement>('.source-pick')!.click();
        await waitFor(() => opened === 'a1');
        expect(opened).to.equal('a1');
    });
});
