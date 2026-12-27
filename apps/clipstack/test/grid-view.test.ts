import { expect } from '@esm-bundle/chai';
import '../src/web-components/grid-view/grid-view';
import { link, settle, shadow, shadowAll, waitForEvent } from './helpers';

async function mount(count: number): Promise<any> {
    const view = document.createElement('cs-grid-view') as any;
    view.items = Array.from({ length: count }, (_, index) =>
        link(String(111111 + index), {
            author: 'u',
            date: `2026-11-${String((index % 28) + 1).padStart(2, '0')} 10:00:00 UTC`,
            thumbnailUrl: `https://example.com/${index}.jpg`,
        }),
    );
    view.activeIndex = 2;
    view.skippedCount = 1;
    document.body.appendChild(view);
    await settle();
    return view;
}

describe('cs-grid-view', () => {
    afterEach(() => document.querySelectorAll('cs-grid-view').forEach((node) => node.remove()));

    it('renders a windowed grid, active frame, and names sidebar with settings', async () => {
        const view = await mount(3000);
        const cards = shadowAll(view, '.card');
        expect(cards.length, 'only in-window cards render').to.be.lessThan(60);
        const sidebar = shadow(view, 'cs-progress-sidebar')!;
        expect(shadow(sidebar, '.count')?.textContent, 'sidebar shows count').to.equal('3 / 3000 · 1 skipped');
        expect((shadow(sidebar, '.auto-advance input') as HTMLInputElement).checked).to.equal(false);
        expect(shadow(sidebar, '.reverse'), 'sidebar has Reverse').to.exist;
        expect(cards.find((card) => card.classList.contains('active'))?.getAttribute('aria-current')).to.equal('true');
        view.remove();
    });

    it('throttles rapid scroll events on a long list and emits one visible-range', async () => {
        const view = await mount(3000);
        const scroller = shadow(view, '.scroller') as HTMLDivElement;
        let ranges = 0;
        view.addEventListener('visible-range', () => {
            ranges += 1;
        });
        for (let step = 1; step <= 30; step += 1) {
            scroller.scrollTop = step * 4000;
            scroller.dispatchEvent(new Event('scroll'));
        }
        view.flushScroll();
        expect(ranges, 'one visible-range after 30 rapid scroll events').to.equal(1);
        expect(shadowAll(view, '.card').length, 'cards stay windowed').to.be.lessThan(60);
        view.remove();
    });

    it('emits open-clip on card click', async () => {
        const view = await mount(10);
        const first = shadow(view, '.card[data-index="0"]') as HTMLButtonElement;
        const opened = waitForEvent(view, 'open-clip');
        first.click();
        expect(((await opened) as CustomEvent).detail.index).to.equal(0);
        view.remove();
    });
});
