import { expect } from '@esm-bundle/chai';
import '../src/web-components/watch-view/watch-view';
import { AUTO_ADVANCE_KEY } from '../src/services/session-store';
import { deepShadow, link, settle, shadow, waitForEvent, waitMs } from './helpers';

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
        const shell = shadow(view, 'cs-sidebar-shell') as any;
        expect(viewport, 'viewport exists').to.exist;
        expect(shell, 'sidebar shell exists').to.exist;

        viewport.dispatchEvent(new CustomEvent('active-index-change', { detail: { index: 2 } }));
        await settle();

        expect(shadow(view, 'vsc-scroll-viewport'), 'viewport is not remounted').to.equal(viewport);
        expect(shadow(view, 'cs-sidebar-shell')).to.equal(shell);
        expect(shell.activeIndex).to.equal(2);
        expect(shell.maxSeen).to.equal(2);
        expect(shadow(shell, '.toggle')?.getAttribute('aria-pressed')).to.equal('false');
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
        expect((shadow(view, 'cs-sidebar-shell') as any).activeIndex).to.equal(2);
        view.remove();
    });

    it('pins the sidebar with the toggle button', async () => {
        const view = await mount();
        const toggle = deepShadow(view, '.toggle') as HTMLButtonElement;
        const drawer = shadow(shadow(view, 'cs-sidebar-shell')!, '.drawer') as HTMLElement;

        toggle.click();
        await settle();
        expect(drawer.classList.contains('open')).to.equal(true);
        expect(toggle.getAttribute('aria-pressed')).to.equal('true');

        toggle.click();
        await settle();
        expect(drawer.classList.contains('open')).to.equal(false);
        view.remove();
    });

    it('forwards sidebar jumps to the viewport', async () => {
        const view = await mount();
        const viewport = shadow(view, 'vsc-scroll-viewport') as any;
        const shell = shadow(view, 'cs-sidebar-shell') as any;
        let jumped = -1;
        viewport.goToIndex = (index: number): void => {
            jumped = index;
        };
        shell.dispatchEvent(new CustomEvent('jump', { detail: { index: 3 } }));
        const EXPECTED_JUMPED = 3;
        expect(jumped).to.equal(EXPECTED_JUMPED);
        view.remove();
    });

    it('persists the auto-advance preference and forwards it to the viewport', async () => {
        const view = await mount();
        const viewport = shadow(view, 'vsc-scroll-viewport') as any;
        const shell = shadow(view, 'cs-sidebar-shell') as any;
        shell.dispatchEvent(new CustomEvent('auto-advance-change', { detail: { enabled: true } }));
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
            const shellItem = (view.shadowRoot.querySelector('cs-sidebar-shell') as any).items[0];
            expect(shellItem.author).to.equal('alice');
            expect(shellItem.title).to.equal('A clip');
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
            await settle();
            expect(view.shadowRoot.querySelector('vsc-scroll-viewport')).to.exist;
            view.remove();
        } finally {
            window.fetch = originalFetch;
        }
    });

    it('re-emits new-list requests from the sidebar', async () => {
        const view = await mount();
        const shell = shadow(view, 'cs-sidebar-shell') as any;
        const emitted = waitForEvent(view, 'new-list');
        shell.dispatchEvent(new CustomEvent('new-list'));
        await emitted;
        view.remove();
    });
});
