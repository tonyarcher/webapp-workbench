import { expect } from '@esm-bundle/chai';
import '../src/web-components/app-shell/app-shell';
import { clearSession, loadSession, saveSession } from '../src/services/session-store';
import { link, settle, shadow } from './helpers';

async function mount(): Promise<any> {
    const shell = document.createElement('cs-app-shell') as any;
    document.body.appendChild(shell);
    await settle();
    return shell;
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

    it('switches to the watch view and persists a list on import', async () => {
        const shell = await mount();
        const items = [link('111111'), link('222222')];
        const importView = shadow(shell, 'cs-import-view') as any;
        importView.dispatchEvent(new CustomEvent('import-parsed', { detail: { items, skipped: [] } }));
        await settle();

        const watch = shadow(shell, 'cs-watch-view') as any;
        expect(watch, 'watch view replaces the import view').to.exist;
        expect(watch.items).to.equal(items);
        expect(watch.skippedCount).to.equal(0);
        expect(loadSession()?.items.length).to.equal(2);
        shell.remove();
    });

    it('resumes a saved session at its cursor', async () => {
        saveSession({
            version: 1,
            items: [link('111111'), link('222222'), link('333333')],
            skipped: [],
            activeIndex: 1,
            maxSeen: 2,
        });
        const shell = await mount();
        const watch = shadow(shell, 'cs-watch-view') as any;
        expect(watch, 'watch view is restored').to.exist;
        expect(watch.startIndex).to.equal(1);
        expect(watch.startMaxSeen).to.equal(2);
        shell.remove();
    });

    it('reverses the list and starts from the other end', async () => {
        const shell = await mount();
        const original = [link('111111'), link('222222'), link('333333')];
        (shadow(shell, 'cs-import-view') as any).dispatchEvent(
            new CustomEvent('import-parsed', { detail: { items: original, skipped: [] } }),
        );
        await settle();

        const watch = shadow(shell, 'cs-watch-view') as any;
        watch.dispatchEvent(new CustomEvent('reverse'));
        await settle();

        const reversed = shadow(shell, 'cs-watch-view') as any;
        expect(reversed.items.map((item: { id: string }) => item.id)).to.deep.equal(['333333', '222222', '111111']);
        expect(reversed.startIndex).to.equal(0);
        expect(loadSession()?.items[0]?.id).to.equal('333333');
        shell.remove();
    });

    it('clears the session on new list and returns to the import screen', async () => {
        const shell = await mount();
        (shadow(shell, 'cs-import-view') as any).dispatchEvent(
            new CustomEvent('import-parsed', { detail: { items: [link('111111')], skipped: [] } }),
        );
        await settle();
        expect(loadSession()).not.to.equal(null);

        const watch = shadow(shell, 'cs-watch-view') as any;
        watch.dispatchEvent(new CustomEvent('new-list'));
        await settle();

        const importAfter = shadow(shell, 'cs-import-view') as any;
        expect(importAfter, 'back to import').to.exist;
        expect(shadow(shell, 'cs-watch-view')).to.equal(null);
        expect(localStorage.getItem('cs-session'), 'session removed').to.equal(null);
        expect(importAfter.text, 'previous paste is cleared').to.equal('');
        expect(importAfter.result, 'previous parse is cleared').to.equal(null);
        expect((shadow(importAfter, '.start-button') as HTMLElement).hidden, 'start is hidden again').to.equal(true);
        shell.remove();
    });

    it('persists enriched links without remounting the watch view', async () => {
        const shell = await mount();
        (shadow(shell, 'cs-import-view') as any).dispatchEvent(
            new CustomEvent('import-parsed', { detail: { items: [link('111111')], skipped: [] } }),
        );
        await settle();
        const watch = shadow(shell, 'cs-watch-view') as any;

        const enriched = [link('111111', { author: 'alice', title: 'Enriched' })];
        watch.dispatchEvent(new CustomEvent('links-enriched', { detail: { items: enriched } }));
        await settle();

        expect(shadow(shell, 'cs-watch-view')).to.equal(watch);
        expect(loadSession()?.items[0]?.author).to.equal('alice');
        shell.remove();
    });
});
