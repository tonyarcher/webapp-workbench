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

describe('clipstack import-to-watch integration', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => {
        document.querySelectorAll('cs-app-shell').forEach((node) => node.remove());
        document.querySelectorAll('.test-host').forEach((node) => node.remove());
        clearSession();
    });

    it('runs the full flow: import, watch, jump, reverse, and new list', async () => {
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

        const watch = shadow(shell, 'cs-watch-view') as HTMLElement;
        const viewport = shadow(watch, 'vsc-scroll-viewport') as any;
        const sidebar = shadow(watch, 'cs-progress-sidebar') as HTMLElement;
        expect(watch, 'watch view replaces the import view').to.exist;
        const EXPECTED_ITEM_COUNT = 3;
        expect(shadowAll(sidebar, 'li.row').length).to.equal(EXPECTED_ITEM_COUNT);
        expect(shadow(sidebar, '.count')?.textContent).to.equal('1 / 3');
        expect(loadSession()?.items.length).to.equal(EXPECTED_ITEM_COUNT);

        (shadow(sidebar, 'li.row button[data-index="2"]') as HTMLButtonElement).click();
        await settle();
        const FLUSH_MS = 50;
        await waitMs(FLUSH_MS);
        await settle();
        expect(viewport.activeIndex, 'sidebar jump moves the viewport').to.equal(2);
        const scroller = viewport.shadowRoot.querySelector('.scroll-viewport') as HTMLElement;
        expect(scroller.scrollTop, 'the selected clip stays on screen').to.be.greaterThan(0);

        (shadow(sidebar, '.reverse') as HTMLButtonElement).click();
        await settle();
        const reversedWatch = shadow(shell, 'cs-watch-view') as any;
        expect(reversedWatch.items.map((item: { id: string }) => item.id)).to.deep.equal([
            '333333',
            '222222',
            '111111',
        ]);
        expect(shadow(shell, 'cs-watch-view')).to.equal(watch, 'watch view is reused across a reverse');

        (shadow(sidebar, '.new-list') as HTMLButtonElement).click();
        await settle();
        expect(shadow(shell, 'cs-import-view'), 'new list returns to import').to.exist;
        expect(localStorage.getItem('cs-session')).to.equal(null);
        shell.remove();
    });
});
