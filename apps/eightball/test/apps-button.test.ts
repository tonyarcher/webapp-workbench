import './setup';
import { expect } from '@esm-bundle/chai';
import 'gateway-umbrella';
import { settle, shadow } from './helpers';

const CATALOG = [
    { id: 'baseball', label: 'Baseball', path: '/public/' },
    { id: 'second', label: 'Second App', path: '/public/' },
];

describe('wb-apps-button tile rendering', () => {
    let originalFetch: typeof fetch;

    beforeEach(() => {
        originalFetch = window.fetch;
        window.fetch = (async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith('/apps.json')) {
                return new Response(JSON.stringify(CATALOG), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                });
            }
            return new Response('{"error":"signed out"}', { status: 401 });
        }) as typeof fetch;
    });

    afterEach(() => {
        window.fetch = originalFetch;
        document.querySelectorAll('wb-apps-button').forEach((node) => node.remove());
    });

    async function mountOpen(): Promise<HTMLElement> {
        const button = document.createElement('wb-apps-button') as HTMLElement;
        button.setAttribute('catalog-url', '/apps.json');
        button.setAttribute('gateway-base', location.origin);
        button.setAttribute('identity-base', location.origin + '/user-api');
        document.body.appendChild(button);
        await settle();
        const launcher = shadow<HTMLButtonElement>(button, '.launcher-button');
        expect(launcher, 'launcher button').to.exist;
        launcher?.click();
        await settle();
        const panel = shadow(button, '.panel');
        expect(panel, 'apps panel').to.exist;
        return panel as HTMLElement;
    }

    it('renders favicon tiles with visible labels and no letter fallback', async () => {
        const panel = await mountOpen();
        const tiles = panel.querySelectorAll('.tile');
        expect(tiles.length).to.equal(CATALOG.length);
        expect(panel.querySelectorAll('.tile-letter').length).to.equal(0);

        const labels = Array.from(panel.querySelectorAll<HTMLElement>('.tile-label'));
        expect(labels.map((label) => label.textContent)).to.deep.equal(['Baseball', 'Second App']);
        for (const label of labels) {
            expect(label.getBoundingClientRect().height).to.be.greaterThan(0);
            expect(label.scrollWidth).to.be.at.most(label.clientWidth);
        }
        const icons = Array.from(panel.querySelectorAll<HTMLImageElement>('.tile-icon'));
        expect(icons.length).to.equal(CATALOG.length);
        expect(icons[0]?.getAttribute('src')).to.equal(location.origin + '/public/favicon.svg');
        expect(icons[1]?.getAttribute('src')).to.equal(location.origin + '/public/favicon.svg');
    });

    it('cycles failed icons through icon.svg and a neutral default without a letter', async () => {
        const panel = await mountOpen();
        const wrapper = panel.querySelector('.tile');
        expect(wrapper?.querySelector('.tile-letter')).to.equal(null);
        const icon = wrapper?.querySelector<HTMLImageElement>('.tile-icon');
        expect(icon).to.exist;
        if (!icon) return;

        icon.dispatchEvent(new Event('error'));
        expect(icon.getAttribute('src')).to.contain('/public/icon.svg');
        icon.dispatchEvent(new Event('error'));
        expect(icon.getAttribute('src')).to.match(/^data:image\/svg\+xml,/);
        icon.dispatchEvent(new Event('error'));
        expect(icon.hidden).to.equal(true);
        expect(wrapper?.querySelector('.tile-letter')).to.equal(null);
    });

    it('keeps labels and icons intact when filtering rerenders the grid', async () => {
        const panel = await mountOpen();
        const search = panel.querySelector<HTMLInputElement>('input.search');
        expect(search).to.exist;
        if (!search) return;
        search.value = 'base';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();

        const labels = Array.from(panel.querySelectorAll<HTMLElement>('.tile-label'));
        expect(labels.map((label) => label.textContent)).to.deep.equal(['Baseball']);
        expect(panel.querySelectorAll('.tile-letter').length).to.equal(0);
        const icon = panel.querySelector<HTMLImageElement>('.tile-icon');
        expect(icon?.getAttribute('src')).to.equal(location.origin + '/public/favicon.svg');
        expect(panel.querySelector<HTMLElement>('.tile-label')?.getBoundingClientRect().height).to.be.greaterThan(0);
    });
});
