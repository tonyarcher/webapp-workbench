import { expect } from '@esm-bundle/chai';
import '../src/web-components/progress-sidebar/progress-sidebar';
import { link, settle, shadow, shadowAll, waitForEvent } from './helpers';

async function mount(items = [link('111111'), link('222222'), link('333333')]): Promise<any> {
    const sidebar = document.createElement('cs-progress-sidebar') as any;
    sidebar.open = true;
    sidebar.items = items;
    document.body.appendChild(sidebar);
    await settle();
    return sidebar;
}

describe('cs-progress-sidebar', () => {
    afterEach(() => document.querySelectorAll('cs-progress-sidebar').forEach((node) => node.remove()));
    it('renders cards with shorthand dates, progress, and controls', async () => {
        const items = [
            link('111111', { author: 'alice', date: '2026-11-29 10:00:00' }),
            link('222222', { author: 'bob' }),
        ];
        const sidebar = await mount(items);
        sidebar.activeIndex = 1;
        sidebar.maxSeen = 1;
        sidebar.skippedCount = 2;
        sidebar.autoAdvance = true;
        await settle();

        expect(shadow(sidebar, '.brand-name')?.textContent).to.equal('Clipstack');
        expect(shadow(sidebar, '.brand-glyph')?.getAttribute('aria-label')).to.equal('Clipstack');
        expect(shadowAll(sidebar, '.card').length).to.equal(2);
        expect(shadow(sidebar, '.card .card-index')?.textContent).to.equal('#1');
        expect(shadow(sidebar, '.card .card-label')?.textContent).to.equal('@alice · 2026-11-29');
        expect(shadow(sidebar, '.count')?.textContent).to.equal('2 / 2 · 2 skipped');
        expect((shadow(sidebar, '.progress-fill') as HTMLElement).style.width).to.equal('100%');
        expect((shadow(sidebar, '.auto-advance input') as HTMLInputElement).checked).to.equal(true);

        const activeCard = shadowAll(sidebar, '.card')[1] as HTMLElement;
        expect(activeCard.classList.contains('active')).to.equal(true);
        expect(activeCard.getAttribute('aria-current')).to.equal('true');
        sidebar.remove();
    });

    it('updates active and seen state when selection changes', async () => {
        const sidebar = await mount();
        sidebar.activeIndex = 2;
        sidebar.maxSeen = 2;
        await settle();

        const updated = shadowAll(sidebar, '.card');
        expect(updated.length).to.equal(3);
        expect((updated[2] as HTMLElement).classList.contains('active')).to.equal(true);
        expect((updated[0] as HTMLElement).classList.contains('seen')).to.equal(true);
        expect(updated[2]?.getAttribute('aria-current')).to.equal('true');
        expect(updated[0]?.hasAttribute('aria-current')).to.equal(false);
        sidebar.remove();
    });

    it('emits jump, auto-advance, reverse, new-list, and close events', async () => {
        const sidebar = await mount();

        const jump = waitForEvent(sidebar, 'jump');
        (shadow(sidebar, '.card[data-index="1"]') as HTMLButtonElement).click();
        expect(((await jump) as CustomEvent).detail.index).to.equal(1);

        const auto = waitForEvent(sidebar, 'auto-advance-change');
        const checkbox = shadow(sidebar, '.auto-advance input') as HTMLInputElement;
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
        expect(((await auto) as CustomEvent).detail.enabled).to.equal(true);

        const reverse = waitForEvent(sidebar, 'reverse');
        (shadow(sidebar, '.reverse') as HTMLButtonElement).click();
        await reverse;

        const newList = waitForEvent(sidebar, 'new-list');
        (shadow(sidebar, '.new-list') as HTMLButtonElement).click();
        await newList;

        const close = waitForEvent(sidebar, 'close');
        (shadow(sidebar, '.close') as HTMLButtonElement).click();
        await close;
        sidebar.remove();
    });
});
