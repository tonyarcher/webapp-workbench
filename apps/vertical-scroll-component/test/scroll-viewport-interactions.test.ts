import { expect } from '@esm-bundle/chai';
import '../src/index';
import { feed, item, settle, shadow, waitForEvent, waitMs } from './helpers';

async function mountViewport(items: ReturnType<typeof feed>, startIndex = 0): Promise<any> {
    const wrapper = document.createElement('div');
    wrapper.style.height = '400px';
    document.body.appendChild(wrapper);
    const viewport = document.createElement('vsc-scroll-viewport') as any;
    viewport.items = items;
    viewport.startIndex = startIndex;
    wrapper.appendChild(viewport);
    await settle();
    return viewport;
}

describe('vsc-scroll-viewport interaction integration', () => {
    it('renders loading, error with retry, and empty states', async () => {
        const viewport = await mountViewport([]);
        expect(shadow(viewport, '.state-title')?.textContent).to.equal('Nothing here yet');

        viewport.loading = true;
        await settle();
        expect(shadow(viewport, '.skeleton-slide'), 'loading skeleton').to.exist;

        viewport.loading = false;
        viewport.error = 'boom';
        await settle();
        expect(shadow(viewport, '.state-detail')?.textContent).to.equal('boom');

        const retried = waitForEvent(viewport, 'retry');
        (shadow(viewport, '.retry-button') as HTMLButtonElement).click();
        await retried;

        viewport.error = null;
        viewport.items = [item(1)];
        await settle();
        expect(shadow(viewport, '.scroll-viewport'), 'slides return after error clears').to.exist;
        viewport.parentElement?.remove();
    });

    it('applies startIndex and re-applies it after resetKey changes', async () => {
        const viewport = await mountViewport(feed(6), 2);
        let scroller = shadow(viewport, '.scroll-viewport') as HTMLElement;
        expect(scroller.scrollTop, 'startIndex scrolls to slide 2').to.equal(800);

        viewport.resetKey = 'first';
        await settle();
        scroller = shadow(viewport, '.scroll-viewport') as HTMLElement;
        scroller.scrollTop = 0;

        viewport.resetKey = 'second';
        await settle();
        scroller = shadow(viewport, '.scroll-viewport') as HTMLElement;
        expect(scroller.scrollTop, 'resetKey returns to startIndex').to.equal(800);
        viewport.parentElement?.remove();
    });

    it('pages with nav arrows, wheel, and keyboard', async () => {
        const viewport = await mountViewport(feed(6));
        const indices: number[] = [];
        viewport.addEventListener('active-index-change', (event: Event) => {
            indices.push((event as CustomEvent<{ index: number }>).detail.index);
        });

        (shadow(viewport, '.nav-arrow.next') as HTMLButtonElement).click();
        await waitMs(600);
        await settle();
        expect(indices[0], 'next arrow').to.equal(1);

        viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
        await waitMs(600);
        await settle();
        expect(indices[1], 'wheel down').to.equal(2);

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        await waitMs(600);
        await settle();
        expect(indices[2], 'keyboard up').to.equal(1);
        expect(viewport.activeIndex).to.equal(1);
        viewport.parentElement?.remove();
    });

    it('emits near-end while approaching the end of the feed', async () => {
        const viewport = await mountViewport(feed(5));
        let nearEnd = 0;
        viewport.addEventListener('near-end', () => nearEnd++);

        viewport.goToIndex(3);
        await settle();
        expect(nearEnd).to.be.greaterThan(0);
        expect(viewport.activeIndex).to.equal(3);
        viewport.parentElement?.remove();
    });

    it('auto-advances when the active video reports playback ended', async () => {
        const items = feed(4, (index) => ({
            videoUrl: index === 0 ? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' : null,
        }));
        const viewport = await mountViewport(items);
        viewport.autoAdvance = true;
        await settle();

        const slide = shadow(viewport, '.slide-inner.active vsc-scroll-slide') as any;
        const video = slide.shadowRoot.querySelector('vsc-media-video') as any;
        const ended = waitForEvent(viewport, 'active-index-change');
        video.onVideoEnded();
        await ended;
        await settle();
        expect(viewport.activeIndex).to.equal(1);
        viewport.parentElement?.remove();
    });
});
