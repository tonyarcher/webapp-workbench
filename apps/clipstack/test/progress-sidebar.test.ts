import { expect } from '@esm-bundle/chai';
import '../src/web-components/progress-sidebar/progress-sidebar';
import { link, settle, shadow, shadowAll, waitForEvent } from './helpers';

async function mount(items = [link('111111'), link('222222'), link('333333')]): Promise<any> {
    const sidebar = document.createElement('cs-progress-sidebar') as any;
    sidebar.items = items;
    document.body.appendChild(sidebar);
    await settle();
    return sidebar;
}

describe('cs-progress-sidebar', () => {
    afterEach(() => document.querySelectorAll('cs-progress-sidebar').forEach((node) => node.remove()));
    it('renders rows with shorthand dates, progress, and controls', async () => {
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
        expect(shadowAll(sidebar, 'li.row').length).to.equal(2);
        expect(shadow(sidebar, 'li.row .row-num')?.textContent).to.equal('#1');
        expect(shadow(sidebar, 'li.row .row-label')?.textContent).to.equal('2026-11-29 / @alice');
        expect(shadow(sidebar, '.count')?.textContent).to.equal('2 / 2 · 2 skipped');
        expect((shadow(sidebar, '.progress-fill') as HTMLElement).style.width).to.equal('100%');
        expect((shadow(sidebar, '.auto-advance input') as HTMLInputElement).checked).to.equal(true);

        const activeRow = shadowAll(sidebar, 'li.row')[1] as HTMLElement;
        expect(activeRow.classList.contains('active')).to.equal(true);
        expect(activeRow.querySelector('button')?.getAttribute('aria-current')).to.equal('true');
        sidebar.remove();
    });

    it('updates active and seen state in place without rebuilding rows', async () => {
        const sidebar = await mount();
        const rows = shadowAll(sidebar, 'li.row');
        sidebar.activeIndex = 2;
        sidebar.maxSeen = 2;
        await settle();

        const updatedRows = shadowAll(sidebar, 'li.row');
        expect(updatedRows[0]).to.equal(rows[0]);
        expect((updatedRows[2] as HTMLElement).classList.contains('active')).to.equal(true);
        expect((updatedRows[0] as HTMLElement).classList.contains('seen')).to.equal(true);
        expect(updatedRows[2]?.querySelector('button')?.getAttribute('aria-current')).to.equal('true');
        expect(updatedRows[0]?.querySelector('button')?.hasAttribute('aria-current')).to.equal(false);
        sidebar.remove();
    });

    it('emits jump, auto-advance, reverse, new-list, and close events', async () => {
        const sidebar = await mount();

        const jump = waitForEvent(sidebar, 'jump');
        (shadow(sidebar, 'li.row button[data-index="1"]') as HTMLButtonElement).click();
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
