import '../test-setup';
import { expect } from '@esm-bundle/chai';

const TOKEN_TTL_SECONDS = 900;
const MS_PER_SECOND = 1000;
const FRAME_COUNT = 6;
import '../../src/web-components/alerts-view/alerts-view';

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function settle(): Promise<void> {
    for (let i = 0; i < FRAME_COUNT; i += 1) await nextFrame();
}

describe('alerts-view', () => {
    let el: HTMLElement | null = null;
    let origFetch: typeof window.fetch;
    let origToken: string | null;

    beforeEach(() => {
        origFetch = window.fetch;
        origToken = localStorage.getItem('times-up.auth.tokens');
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 'test-access',
                refresh: 'r',
                exp: Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS,
            }),
        );
    });

    afterEach(() => {
        window.fetch = origFetch;
        if (origToken === null) localStorage.removeItem('times-up.auth.tokens');
        else localStorage.setItem('times-up.auth.tokens', origToken);
        el?.remove();
        el = null;
    });

    it('shows an empty state when there are no alerts', async () => {
        window.fetch = async () =>
            new Response(JSON.stringify({ alerts: [] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });

        el = document.createElement('alerts-view');
        document.body.appendChild(el);
        await settle();

        const sr = el.shadowRoot as ShadowRoot;
        expect(sr.textContent).to.contain('No alerts yet');
        const focus = sr.querySelector('button');
        expect(focus?.textContent).to.contain('Focus these');
        expect((focus as HTMLButtonElement).disabled).to.equal(true);
    });

    it('lists breaking clusters with expandable member sources', async () => {
        window.fetch = async (input: unknown) => {
            const url = String(input);
            if (url.includes('/api/clusters/') && url.endsWith('/members')) {
                return new Response(
                    JSON.stringify({
                        items: [{ id: 'm1', title: 'Grid storage expands', feedId: 'f1', publishedAt: 1700000000000 }],
                    }),
                    {
                        status: 200,
                        headers: { 'Content-Type': 'application/json' },
                    },
                );
            }
            if (url.includes('/api/clusters')) {
                return new Response(
                    JSON.stringify({
                        clusters: [
                            {
                                id: 'topic:abc',
                                label: 'Battery',
                                memberCount: 6,
                                growthRate: 1,
                                firstSeen: Date.now(),
                                lastSeen: Date.now(),
                            },
                        ],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } },
                );
            }
            return new Response(JSON.stringify({ alerts: [] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        };

        el = document.createElement('alerts-view');
        document.body.appendChild(el);
        await settle();

        const sr = el.shadowRoot as ShadowRoot;
        expect(sr.textContent).to.contain('Breaking: Battery');
        expect(sr.textContent).to.contain('6 sources');
        expect(sr.textContent).to.not.contain('No alerts yet');

        const toggle = Array.from(sr.querySelectorAll('button')).find((b) => b.textContent === 'Show sources');
        expect(toggle).to.not.equal(undefined);
        toggle!.click();
        await settle();

        expect(sr.textContent).to.contain('Grid storage expands');
        let opened: string | null = null;
        el.addEventListener('open-cluster-member', (e) => {
            opened = (e as CustomEvent<{ id: string }>).detail.id;
        });
        const member = Array.from(sr.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Grid storage expands'),
        );
        member!.click();
        expect(opened).to.equal('m1');
    });

    it('still shows breaking clusters when alerts fail to load', async () => {
        window.fetch = async (input: unknown) => {
            const url = String(input);
            if (url.includes('/api/clusters')) {
                return new Response(
                    JSON.stringify({
                        clusters: [
                            {
                                id: 'topic:abc',
                                label: 'Battery',
                                memberCount: 6,
                                growthRate: 1,
                                firstSeen: Date.now(),
                                lastSeen: Date.now(),
                            },
                        ],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } },
                );
            }
            throw new Error('alerts down');
        };

        el = document.createElement('alerts-view');
        document.body.appendChild(el);
        await settle();

        const sr = el.shadowRoot as ShadowRoot;
        expect(sr.querySelector('[role="alert"]')).to.not.equal(null);
        expect(sr.textContent).to.contain('Breaking: Battery');
        expect(sr.textContent).to.not.contain('No alerts yet');
    });

    it('shows an error state when alerts fail to load', async () => {
        window.fetch = async () => {
            throw new Error('network down');
        };

        el = document.createElement('alerts-view');
        document.body.appendChild(el);
        await settle();

        const sr = el.shadowRoot as ShadowRoot;
        const err = sr.querySelector('[role="alert"]');
        expect(err).to.not.equal(null);
        expect(err?.textContent).to.contain('Could not load alerts');
        expect(sr.textContent).to.not.contain('No alerts yet');
    });
});
