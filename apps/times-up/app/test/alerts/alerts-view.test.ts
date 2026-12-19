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
});
