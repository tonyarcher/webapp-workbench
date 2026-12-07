import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { clearSavedArticles, setActiveAccount } from '../../src/db/db';

const TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 20;
const TEST_DEADLINE_MS = 5000;
import '../../src/web-components/saved-view/saved-view';

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + TEST_DEADLINE_MS;
    while (!done() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    expect(done()).to.equal(true);
}

const saved = {
    id: 's1',
    articleId: 'a1',
    title: 'Plane reading',
    summary: 'A summary.',
    content: '<p>Cabin body</p>',
    savedAt: 1000,
};

describe('saved offline pack', () => {
    const originalFetch = globalThis.fetch;
    let view: HTMLElement;

    beforeEach(() => {
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
            }),
        );
        setActiveAccount('test-user');
    });

    afterEach(async () => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        await clearSavedArticles();
        setActiveAccount(null);
        const cache = await caches.open('times-up-offline-pack');
        for (const request of await cache.keys()) await cache.delete(request);
        view?.remove();
    });

    it('packs saved articles and reports progress', async () => {
        globalThis.fetch = async () =>
            new Response(JSON.stringify({ items: [saved] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        view = document.createElement('saved-view');
        document.body.appendChild(view);

        await waitFor(() => view.shadowRoot?.textContent?.includes('Plane reading') ?? false);
        expect(view.shadowRoot?.textContent).to.contain('Download offline pack');

        const download = [...view.shadowRoot!.querySelectorAll('button')].find(
            (button) => button.textContent === 'Download offline pack',
        );
        download!.click();

        await waitFor(() => view.shadowRoot?.textContent?.includes('Packed 1 of 1') ?? false);
        const cache = await caches.open('times-up-offline-pack');
        const keys = (await cache.keys()).map((request) => request.url);
        expect(keys.some((url) => url.includes(encodeURIComponent('offline:body:s1')))).to.equal(true);
    });
});
