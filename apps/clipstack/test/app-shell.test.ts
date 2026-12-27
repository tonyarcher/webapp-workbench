import { expect } from '@esm-bundle/chai';
import '../src/web-components/app-shell/app-shell';
import { clearSession, loadSession, saveSession } from '../src/services/session-store';
import { link, settle, shadow, shadowAll, waitForEvent } from './helpers';

async function mount(): Promise<any> {
    const shell = document.createElement('cs-app-shell') as any;
    document.body.appendChild(shell);
    await settle();
    return shell;
}

async function importItems(shell: any, items: any[]): Promise<void> {
    (shadow(shell, 'cs-import-view') as any).dispatchEvent(
        new CustomEvent('import-parsed', { detail: { items, skipped: [] } }),
    );
    await settle();
}

async function enterWatch(shell: any, index = 0): Promise<any> {
    const grid = shadow(shell, 'cs-grid-view') as any;
    grid.dispatchEvent(new CustomEvent('open-clip', { detail: { index } }));
    await settle();
    return shadow(shell, 'cs-watch-view') as any;
}

describe('cs-app-shell', () => {
    let originalFetch: typeof fetch;
    beforeEach(() => {
        localStorage.clear();
        // Shell tests do not exercise oEmbed; keep the watch view from probing.
        originalFetch = window.fetch;
        window.fetch = (async () => ({ ok: false })) as unknown as typeof fetch;
    });
    afterEach(() => {
        window.fetch = originalFetch;
        document.querySelectorAll('cs-app-shell').forEach((node) => node.remove());
        clearSession();
    });

    it('renders no apps launcher bar, so the watch view gets the full height', async () => {
        const shell = await mount();
        expect(shadow(shell, 'wb-apps-button'), 'no apps button in the shell').to.equal(null);
        expect(shadow(shell, '.launcher-bar'), 'no launcher bar taking vertical space').to.equal(null);
        shell.remove();
    });

    it('starts on the import screen with no saved session', async () => {
        const shell = await mount();
        expect(shadow(shell, 'main > cs-import-view'), 'import view is mounted').to.exist;
        expect(shadow(shell, 'cs-watch-view')).to.equal(null);
        shell.remove();
    });

    it('switches to the full-screen grid and persists a list on import', async () => {
        const shell = await mount();
        const items = [link('111111'), link('222222')];
        await importItems(shell, items);

        const grid = shadow(shell, 'cs-grid-view') as any;
        expect(grid, 'grid view replaces the import view').to.exist;
        expect(grid.items).to.equal(items);
        expect(grid.skippedCount).to.equal(0);
        expect(loadSession()?.items.length).to.equal(2);
        shell.remove();
    });

    it('swaps to single-video view on card click and back to grid with last-watched highlighted', async () => {
        const shell = await mount();
        await importItems(shell, [
            link('111111'),
            link('222222'),
            link('333333', { author: 'carol', date: '2026-11-29 10:00:00 UTC' }),
        ]);
        const grid = shadow(shell, 'cs-grid-view') as any;

        const watch = await enterWatch(shell, 2);
        expect(watch, 'watch view replaces the grid').to.exist;
        expect(watch.startIndex).to.equal(2);
        expect(shadow(shell, 'cs-grid-view')).to.equal(null);

        const back = waitForEvent(watch, 'back-to-grid');
        (shadow(watch, '.grid-toggle') as HTMLButtonElement).click();
        await back;
        await settle();

        expect(shadow(shell, 'cs-grid-view'), 'grid returns').to.equal(grid);
        expect(grid.activeIndex).to.equal(2);
        const cards = shadowAll(grid, '.card');
        expect(cards[cards.length - 1]?.classList.contains('active'), 'last watched tile is highlighted').to.equal(
            true,
        );
        expect(shadow(shadow(grid, 'cs-progress-sidebar')!, '.row.active .row-label')?.textContent).to.contain(
            '@carol',
        );
        shell.remove();
    });

    it('resumes a saved session in the grid at its cursor', async () => {
        saveSession({
            version: 1,
            items: [link('111111'), link('222222'), link('333333')],
            skipped: [],
            activeIndex: 1,
            maxSeen: 2,
        });
        const shell = await mount();
        const grid = shadow(shell, 'cs-grid-view') as any;
        expect(grid, 'grid view is restored').to.exist;
        expect(grid.activeIndex).to.equal(1);
        expect(grid.maxSeen).to.equal(2);
        shell.remove();
    });

    it('reverses the list and starts from the other end', async () => {
        const shell = await mount();
        const original = [link('111111'), link('222222'), link('333333')];
        await importItems(shell, original);

        const grid = shadow(shell, 'cs-grid-view') as any;
        grid.dispatchEvent(new CustomEvent('reverse'));
        await settle();

        expect(grid.items.map((item: { id: string }) => item.id)).to.deep.equal(['333333', '222222', '111111']);
        expect(loadSession()?.items[0]?.id).to.equal('333333');
        shell.remove();
    });

    it('clears the session on new list and returns to the import screen', async () => {
        const shell = await mount();
        await importItems(shell, [link('111111')]);
        expect(loadSession()).not.to.equal(null);

        const grid = shadow(shell, 'cs-grid-view') as any;
        grid.dispatchEvent(new CustomEvent('new-list'));
        await settle();

        const importAfter = shadow(shell, 'cs-import-view') as any;
        expect(importAfter, 'back to import').to.exist;
        expect(shadow(shell, 'cs-grid-view')).to.equal(null);
        expect(localStorage.getItem('cs-session'), 'session removed').to.equal(null);
        expect(importAfter.text, 'previous paste is cleared').to.equal('');
        expect(importAfter.result, 'previous parse is cleared').to.equal(null);
        expect((shadow(importAfter, '.start-button') as HTMLElement).hidden, 'start is hidden again').to.equal(true);
        shell.remove();
    });

    it('persists enriched links without remounting the watch view', async () => {
        const shell = await mount();
        await importItems(shell, [link('111111')]);
        const watch = await enterWatch(shell);

        const enriched = [link('111111', { author: 'alice', title: 'Enriched' })];
        watch.dispatchEvent(new CustomEvent('links-enriched', { detail: { items: enriched } }));
        await settle();

        expect(shadow(shell, 'cs-watch-view')).to.equal(watch);
        expect(loadSession()?.items[0]?.author).to.equal('alice');
        shell.remove();
    });
});
