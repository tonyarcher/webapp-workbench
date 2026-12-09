import { expect } from '@esm-bundle/chai';
import '../src/web-components/watch-view/watch-view';
import { AUTO_ADVANCE_KEY } from '../src/services/session-store';
import { link, settle, shadow, waitForEvent, waitMs } from './helpers';

const VIDEO_ID_BASE = 111111;
const FLUSH_MS = 50;

function items(count: number) {
    // pageUrl set -> no oEmbed fetch during DOM tests.
    return Array.from({ length: count }, (_, index) =>
        link(String(VIDEO_ID_BASE + index), { pageUrl: `https://www.tiktok.com/@user/video/${VIDEO_ID_BASE + index}` }),
    );
}

async function mount(count = 4): Promise<any> {
    const wrapper = document.createElement('div');
    wrapper.className = 'test-host';
    wrapper.style.height = '400px';
    document.body.appendChild(wrapper);
    const view = document.createElement('cs-watch-view') as any;
    view.items = items(count);
    view.skippedCount = 1;
    wrapper.appendChild(view);
    await settle();
    return view;
}

describe('cs-watch-view', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => {
        document.querySelectorAll('cs-watch-view').forEach((node) => node.remove());
        document.querySelectorAll('.test-host').forEach((node) => node.remove());
    });

    it('builds the shell once and patches children when the active slide changes', async () => {
        const view = await mount();
        const viewport = shadow(view, 'vsc-scroll-viewport') as any;
        const sidebar = shadow(view, 'cs-progress-sidebar') as any;
        const rail = shadow(view, '.rail-toggle') as HTMLButtonElement;
        expect(viewport, 'viewport exists').to.exist;
        expect(sidebar, 'sidebar exists').to.exist;

        viewport.dispatchEvent(new CustomEvent('active-index-change', { detail: { index: 2 } }));
        await settle();

        expect(shadow(view, 'vsc-scroll-viewport'), 'viewport is not remounted').to.equal(viewport);
        expect(shadow(view, 'cs-progress-sidebar')).to.equal(sidebar);
        expect(sidebar.activeIndex).to.equal(2);
        expect(sidebar.maxSeen).to.equal(2);
        expect(rail.getAttribute('aria-expanded')).to.equal('false');
        view.remove();
    });

    it('keeps the viewport on the selected slide after a real jump', async () => {
        const INITIAL_COUNT = 4;
        const view = await mount(INITIAL_COUNT);
        const viewport = shadow(view, 'vsc-scroll-viewport') as any;
        const scroller = viewport.shadowRoot.querySelector('.scroll-viewport') as HTMLElement;
        expect(scroller.clientHeight).to.be.greaterThan(0);

        viewport.goToIndex(2);
        await settle();
        await waitMs(FLUSH_MS);
        await settle();

        expect(viewport.activeIndex, 'active slide stays on 2').to.equal(2);
        expect(scroller.scrollTop, 'scroll position is not reset').to.be.greaterThan(0);
        const sidebar = shadow(view, 'cs-progress-sidebar') as any;
        expect(sidebar.activeIndex).to.equal(2);
        view.remove();
    });

    it('toggles the sidebar with the rail button and Escape', async () => {
        const view = await mount();
        const rail = shadow(view, '.rail-toggle') as HTMLButtonElement;
        const sidebar = shadow(view, 'cs-progress-sidebar') as HTMLElement;

        rail.click();
        await settle();
        expect(sidebar.className).to.equal('sidebar open');
        expect(rail.getAttribute('aria-label')).to.equal('Close list');
        expect(rail.getAttribute('aria-expanded')).to.equal('true');

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await settle();
        expect(sidebar.className).to.equal('sidebar');
        expect(rail.getAttribute('aria-label')).to.equal('Open list');
        view.remove();
    });

    it('forwards sidebar jumps to the viewport', async () => {
        const view = await mount();
        const viewport = shadow(view, 'vsc-scroll-viewport') as any;
        const sidebar = shadow(view, 'cs-progress-sidebar') as any;
        let jumped = -1;
        viewport.goToIndex = (index: number): void => {
            jumped = index;
        };
        sidebar.dispatchEvent(new CustomEvent('jump', { detail: { index: 3 } }));
        const EXPECTED_JUMPED = 3;
        expect(jumped).to.equal(EXPECTED_JUMPED);
        view.remove();
    });

    it('persists the auto-advance preference and forwards it to the viewport', async () => {
        const view = await mount();
        const viewport = shadow(view, 'vsc-scroll-viewport') as any;
        const sidebar = shadow(view, 'cs-progress-sidebar') as any;
        sidebar.dispatchEvent(new CustomEvent('auto-advance-change', { detail: { enabled: true } }));
        await settle();

        expect(localStorage.getItem(AUTO_ADVANCE_KEY)).to.equal('1');
        expect(viewport.autoAdvance).to.equal(true);
        view.remove();
    });

    it('flushes the pending progress cursor on pagehide', async () => {
        const view = await mount();
        const viewport = shadow(view, 'vsc-scroll-viewport') as any;
        viewport.dispatchEvent(new CustomEvent('active-index-change', { detail: { index: 1 } }));

        const progress = waitForEvent(view, 'progress');
        // Synthetic pagehide on window tears down the Playwright session
        // under wtr, so invoke the registered handler directly.
        (view as any).flushProgress();
        const event = await progress;
        expect((event as CustomEvent).detail).to.deep.equal({ index: 1, maxSeen: 1 });
        view.remove();
    });

    it('closes the sidebar when the sidebar emits close', async () => {
        const view = await mount();
        const rail = shadow(view, '.rail-toggle') as HTMLButtonElement;
        rail.click();
        await settle();
        const sidebar = shadow(view, 'cs-progress-sidebar') as HTMLElement;
        expect(sidebar.className).to.equal('sidebar open');
        sidebar.dispatchEvent(new CustomEvent('close'));
        await settle();
        expect(sidebar.className).to.equal('sidebar');
        view.remove();
    });

    it('applies oEmbed data to the watched clip and emits an enrichment', async () => {
        const originalFetch = window.fetch;
        window.fetch = (async () =>
            new Response(
                JSON.stringify({
                    author_unique_id: 'alice',
                    author_name: 'Alice',
                    title: 'A clip',
                    thumbnail_url: 'https://example.com/poster.jpg',
                }),
            )) as unknown as typeof fetch;
        try {
            const view = document.createElement('cs-watch-view') as any;
            view.items = [link('111111')];
            document.body.appendChild(view);
            await settle();

            const enriched = waitForEvent(view, 'links-enriched');
            await enriched;
            const sidebarItem = (view.shadowRoot.querySelector('cs-progress-sidebar') as any).items[0];
            expect(sidebarItem.author).to.equal('alice');
            expect(sidebarItem.title).to.equal('A clip');
            view.remove();
        } finally {
            window.fetch = originalFetch;
        }
    });

    it('survives failed oEmbed probes without crashing', async () => {
        const originalFetch = window.fetch;
        window.fetch = (async () => {
            throw new Error('offline');
        }) as unknown as typeof fetch;
        try {
            const view = document.createElement('cs-watch-view') as any;
            view.items = [link('111111')];
            document.body.appendChild(view);
            await settle();
            await new Promise<void>((resolve) => setTimeout(resolve, FLUSH_MS));
            expect(view.shadowRoot.querySelector('vsc-scroll-viewport')).to.exist;
            view.remove();
        } finally {
            window.fetch = originalFetch;
        }
    });

    it('re-emits new-list requests from the sidebar', async () => {
        const view = await mount();
        const sidebar = shadow(view, 'cs-progress-sidebar') as any;
        const emitted = waitForEvent(view, 'new-list');
        sidebar.dispatchEvent(new CustomEvent('new-list'));
        await emitted;
        view.remove();
    });
});
