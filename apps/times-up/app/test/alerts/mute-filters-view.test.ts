import '../test-setup';
import { expect } from '@esm-bundle/chai';
import type { MuteRule } from '../../src/services/filters/mute-rules';
import {
    clearMuteStorage,
    json,
    local,
    mountView,
    remote,
    seedTokens,
    waitFor,
    type MuteFiltersView,
} from './mute-filters-fixtures';

describe('mute filter sync', function () {
    const originalFetch = globalThis.fetch;
    let view: MuteFiltersView;

    beforeEach(() => {
        seedTokens();
        clearMuteStorage();
    });

    afterEach(() => {
        view?.remove();
        globalThis.fetch = originalFetch;
        clearMuteStorage();
        localStorage.removeItem('times-up.auth.tokens');
        localStorage.removeItem('times-up.auth.accounts');
        localStorage.removeItem('times-up.auth.active');
    });

    it('pushes local rules when the server has no version', async () => {
        localStorage.setItem('times-up:mute-rules', JSON.stringify(local));
        let pushed = '';
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushed = String(init.body);
                return json({ version: 1, rules: local });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(() => view.shadowRoot?.textContent?.includes('Mute rules synced.') ?? false);
        expect(JSON.parse(pushed)).to.deep.equal({ expectedVersion: 0, rules: local });
        const add = view.shadowRoot!.querySelector<HTMLButtonElement>('[data-setting="add-rule"]')!;
        expect(add.disabled).to.equal(false);
        add.click();
        expect(view.shadowRoot!.querySelector<HTMLInputElement>('input')).not.to.equal(null);
        expect(view.shadowRoot?.textContent).to.contain('Finish or delete the empty rule');
    });

    it('shows a conflict and can adopt server rules', async () => {
        localStorage.setItem('times-up:mute-rules', JSON.stringify(local));
        globalThis.fetch = async () => json({ version: 2, rules: remote });
        view = mountView();

        await waitFor(() => view.shadowRoot?.textContent?.includes('Local and server mute rules differ.') ?? false);
        const useServer = [...view.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent === 'Use server rules',
        );
        useServer!.click();

        expect(view.shadowRoot!.querySelector<HTMLInputElement>('input[type="text"]')?.value).to.equal('server');
        expect(view.shadowRoot?.textContent).to.contain('Server mute rules loaded.');
    });

    it('disables the bundle editor while a sync is in flight', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:9:b',
                    name: 'Busy',
                    scope: { kind: 'all' },
                    keywords: [{ key: 'sponsored', volume: 'mute' }],
                },
            ]),
        );
        let release: (() => void) | null = null;
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return new Promise<Response>((resolve) => {
                    release = () => resolve(json({ version: 1, rules: body.rules }));
                });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        // The mount expansion pushes and holds the view busy until it resolves.
        // Release in finally: a failed assertion must not leave the PUT pending
        // and hang the next test on this suite's long waitFor deadline.
        try {
            await waitFor(() => release !== null);
            const add = view.shadowRoot!.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')!;
            expect(add.disabled).to.equal(true);
        } finally {
            // waitFor guaranteed non-null on the success path; the cast keeps a
            // failed waitFor from masking its own assertion error with a TypeError.
            const finish = release as (() => void) | null;
            if (finish) finish();
        }
        await waitFor(
            () =>
                (view.shadowRoot?.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')?.disabled ?? true) ===
                false,
        );
        expect(view.shadowRoot!.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')!.disabled).to.equal(
            false,
        );
    });

    const conflictBundle = {
        id: 'bundle:7:c',
        name: 'Conflict bundle',
        scope: { kind: 'all' },
        keywords: [{ key: 'sponsored', volume: 'mute' }],
    };

    it('does not expand or push while a conflict waits for a choice', async () => {
        localStorage.setItem('times-up:mute-rules', JSON.stringify(local));
        localStorage.setItem('times-up:keyword-bundles:v1', JSON.stringify([conflictBundle]));
        let pushed = '';
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushed = String(init.body);
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: 3, rules: body.rules });
            }
            return json({ version: 2, rules: remote });
        };
        view = mountView();

        await waitFor(() => view.shadowRoot?.textContent?.includes('Local and server mute rules differ.') ?? false);
        // The conflict must not resolve itself: no expansion, no push.
        expect(pushed).to.equal('');
        expect(view.shadowRoot?.textContent).not.to.contain('Mute rules synced.');

        // Choosing the server copy re-applies the bundle's rule and pushes it,
        // so the next mount does not raise the same conflict again.
        const useServer = [...view.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent === 'Use server rules',
        );
        useServer!.click();
        await waitFor(() => pushed !== '');
        const body = JSON.parse(pushed) as { expectedVersion: number; rules: MuteRule[] };
        expect(body.expectedVersion).to.equal(2);
        expect(body.rules.map((rule) => rule.id)).to.deep.equal(['remote', 'bundle-rule:bundle:7:c']);
    });

    it('expands bundles when the reader chooses local rules', async () => {
        localStorage.setItem('times-up:mute-rules', JSON.stringify(local));
        localStorage.setItem('times-up:keyword-bundles:v1', JSON.stringify([conflictBundle]));
        let pushed = '';
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushed = String(init.body);
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: 3, rules: body.rules });
            }
            return json({ version: 2, rules: remote });
        };
        view = mountView();

        await waitFor(() => view.shadowRoot?.textContent?.includes('Local and server mute rules differ.') ?? false);
        const useLocal = [...view.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent === 'Use local rules',
        );
        useLocal!.click();
        await waitFor(() => pushed !== '');
        const body = JSON.parse(pushed) as { expectedVersion: number; rules: MuteRule[] };
        expect(body.expectedVersion).to.equal(2);
        expect(body.rules.map((rule) => rule.id)).to.deep.equal(['local', 'bundle-rule:bundle:7:c']);
    });

    it('locks every edit while a conflict waits for a choice', async () => {
        localStorage.setItem('times-up:mute-rules', JSON.stringify(local));
        localStorage.setItem('times-up:keyword-bundles:v1', JSON.stringify([conflictBundle]));
        let pushes = 0;
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushes++;
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: 3, rules: body.rules });
            }
            return json({ version: 2, rules: remote });
        };
        view = mountView();

        await waitFor(() => view.shadowRoot?.textContent?.includes('Local and server mute rules differ.') ?? false);
        // Every control that persists is frozen until the reader picks a
        // side: an edit here would push and clear the conflict silently.
        const add = view.shadowRoot!.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')!;
        expect(add.disabled).to.equal(true);
        const addRule = view.shadowRoot!.querySelector<HTMLButtonElement>('[data-setting="add-rule"]')!;
        expect(addRule.disabled).to.equal(true);
        const toggle = view.shadowRoot!.querySelector<HTMLInputElement>('.rule-toggle input')!;
        expect(toggle.disabled).to.equal(true);

        // The editor stays visible but every control in it is frozen too.
        const bundleName = view.shadowRoot!.querySelector<HTMLInputElement>('[data-bundle-name]')!;
        expect(bundleName.disabled).to.equal(true);
        const saveKeyword = view.shadowRoot!.querySelector<HTMLButtonElement>('[data-bundle-add-keyword]')!;
        expect(saveKeyword.disabled).to.equal(true);

        add.click();
        addRule.click();
        expect(pushes).to.equal(0);
        expect(view.shadowRoot?.textContent).to.contain('Local and server mute rules differ.');
    });

    it('does not show a conflict for semantically equal rules with different shape', async () => {
        localStorage.setItem(
            'times-up:mute-rules',
            JSON.stringify([
                { enabled: true, id: 'local', match: 'title', mode: 'plain', scope: { kind: 'all' }, terms: ['local'] },
            ]),
        );
        globalThis.fetch = async () =>
            json({
                version: 2,
                rules: [
                    {
                        id: 'local',
                        terms: ['local'],
                        match: 'title',
                        mode: 'plain',
                        enabled: true,
                        scope: { kind: 'all', folderIds: [] },
                    },
                ],
            });
        view = mountView();

        await waitFor(
            () => (view.shadowRoot?.querySelector('input[type="text"]') as HTMLInputElement | null)?.value === 'local',
        );
        expect(view.shadowRoot?.textContent).not.to.contain('Local and server mute rules differ.');
    });
});
