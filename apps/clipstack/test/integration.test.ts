import { expect } from '@esm-bundle/chai';
import '../src/web-components/app-shell/app-shell';
import { clearSession, loadSession } from '../src/services/session-store';
import { settle, shadow, shadowAll, waitMs } from './helpers';

async function pasteAndStart(shell: HTMLElement, urls: string[]): Promise<void> {
    const importView = shadow(shell, 'cs-import-view') as HTMLElement;
    const textarea = shadow(importView, 'textarea.paste') as HTMLTextAreaElement;
    textarea.value = urls.join('\n');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    (shadow(importView, '.load-button') as HTMLButtonElement).click();
    await settle();
    (shadow(importView, '.start-button') as HTMLButtonElement).click();
    await settle();
}

describe('clipstack import-to-grid-to-watch integration', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => {
        document.querySelectorAll('cs-app-shell').forEach((node) => node.remove());
        document.querySelectorAll('.test-host').forEach((node) => node.remove());
        clearSession();
    });

    it('runs the full flow: import, grid, open clip, jump, back to grid, reverse, and new list', async () => {
        const wrapper = document.createElement('div');
        wrapper.className = 'test-host';
        wrapper.style.height = '400px';
        document.body.appendChild(wrapper);
        const shell = document.createElement('cs-app-shell') as any;
        wrapper.appendChild(shell);
        await settle();

        await pasteAndStart(shell, [
            'https://www.tiktok.com/@alice/video/111111',
            'https://www.tiktok.com/@bob/video/222222',
            'https://www.tiktok.com/@carol/video/333333',
        ]);

        const grid = shadow(shell, 'cs-grid-view') as any;
        expect(grid, 'grid view replaces the import view').to.exist;
        const EXPECTED_ITEM_COUNT = 3;
        expect(shadowAll(grid, '.card').length).to.equal(EXPECTED_ITEM_COUNT);
        expect(shadow(shadow(grid, 'cs-progress-sidebar')!, '.count')?.textContent).to.equal('1 / 3');
        expect(loadSession()?.items.length).to.equal(EXPECTED_ITEM_COUNT);

        (shadow(grid, '.card[data-index="2"]') as HTMLButtonElement).click();
        await settle();
        const watch = shadow(shell, 'cs-watch-view') as HTMLElement;
        const viewport = shadow(watch, 'vsc-scroll-viewport') as any;
        const sidebar = shadow(watch, 'cs-progress-sidebar') as HTMLElement;
        expect(watch, 'card click opens watch view').to.exist;
        expect(viewport.startIndex, 'watch starts on the clicked clip').to.equal(2);

        (shadow(sidebar, 'li.row button[data-index="0"]') as HTMLButtonElement).click();
        await settle();
        const FLUSH_MS = 50;
        await waitMs(FLUSH_MS);
        await settle();
        expect(viewport.activeIndex, 'sidebar jump moves the viewport').to.equal(0);
        // progress is debounced (300ms) before the shell refreshes grid.activeIndex
        await waitMs(350);
        await settle();

        (shadow(shell, 'cs-watch-view') as any).dispatchEvent(new CustomEvent('back-to-grid'));
        await settle();
        expect(shadow(shell, 'cs-grid-view'), 'back returns to grid').to.equal(grid);
        expect(grid.activeIndex).to.equal(0);

        const gridSidebar = shadow(grid, 'cs-progress-sidebar')!;
        (shadow(gridSidebar, '.reverse') as HTMLButtonElement).click();
        await settle();
        expect(grid.items.map((item: { id: string }) => item.id)).to.deep.equal(['333333', '222222', '111111']);

        (shadow(gridSidebar, '.new-list') as HTMLButtonElement).click();
        await settle();
        expect(shadow(shell, 'cs-import-view'), 'new list returns to import').to.exist;
        expect(localStorage.getItem('cs-session')).to.equal(null);
        shell.remove();
    });
});
