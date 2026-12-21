import '../test-setup';
import { expect } from '@esm-bundle/chai';
import type { MuteRule } from '../../src/services/filters/mute-rules';
import { getScopedItem } from '../../src/services/account-scope';
import { loadKeywordPreferences } from '../../src/services/storage/keyword-preferences';
import { clearMuteStorage, json, mountView, seedTokens, waitFor, type MuteFiltersView } from './mute-filters-fixtures';

describe('mute filter bundles', function () {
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

    it('expands a seeded bundle into a pushed mute rule', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:9:x',
                    name: 'Tech noise',
                    scope: { kind: 'all' },
                    keywords: [
                        { key: 'sponsored', volume: 'mute' },
                        { key: 'ai', volume: 'more' },
                    ],
                },
            ]),
        );
        let pushed = '';
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushed = String(init.body);
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: 1, rules: body.rules });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(() => pushed !== '');
        const body = JSON.parse(pushed) as { rules: MuteRule[] };
        const rule = body.rules.find((item) => item.id === 'bundle-rule:bundle:9:x');
        expect(rule).not.to.equal(undefined);
        expect(rule!.terms).to.deep.equal(['sponsored']);
        expect(rule!.match).to.equal('either');
        expect(view.shadowRoot?.querySelector<HTMLInputElement>('[data-bundle-name]')?.value).to.equal('Tech noise');
        // The promotion keyword is not a mute rule; it only reaches keyword
        // preferences when the bundle is saved through the editor.
        expect(body.rules.some((item) => item.terms.includes('ai'))).to.equal(false);
    });

    it('adds a bundle through the editor and stores it', async () => {
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') return json({ version: 2, rules: [] });
            return json({ version: 1, rules: [] });
        };
        view = mountView();

        await waitFor(
            () =>
                (view.shadowRoot?.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')?.disabled ?? true) ===
                false,
        );
        view.shadowRoot!.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')!.click();

        await waitFor(() => view.shadowRoot?.querySelector('[data-bundle-name]') !== null);
        expect(view.shadowRoot?.querySelector<HTMLInputElement>('[data-bundle-name]')).not.to.equal(null);
        expect(view.shadowRoot?.textContent).to.contain('No mute rules');
        const stored = getScopedItem('times-up:keyword-bundles:v1') ?? '';
        expect(stored).to.contain('"id":"bundle:');
        expect(stored).to.contain('"keywords":[{"key":"","volume":"mute"}]');
    });

    it('expands a folder-scoped bundle and follows the folder multiselect', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:7:f',
                    name: 'Folder bundle',
                    scope: { kind: 'folders', folderIds: ['f1'] },
                    keywords: [{ key: 'sponsored', volume: 'mute' }],
                },
            ]),
        );
        const pushes: string[] = [];
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (init?.method === 'PUT') {
                pushes.push(String(init.body));
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: pushes.length, rules: body.rules });
            }
            if (url.includes('/library/folders')) {
                return json({
                    folders: [
                        { id: 'f1', title: 'Tech' },
                        { id: 'f2', title: 'News' },
                    ],
                    savedSearches: [],
                });
            }
            if (url.includes('/library/feeds')) return json({ feeds: [] });
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(() => pushes.length > 0);
        const first = JSON.parse(pushes[0]!) as { rules: MuteRule[] };
        const rule = first.rules.find((item) => item.id === 'bundle-rule:bundle:7:f');
        expect(rule!.scope).to.deep.equal({ kind: 'folders', folderIds: ['f1'] });

        // The multiselect renders both folders with the bundle scope checked.
        await waitFor(
            () =>
                view.shadowRoot?.querySelectorAll('[data-bundle-folder]').length === 2 &&
                (view.shadowRoot?.querySelector<HTMLButtonElement>('[data-bundle-delete]')?.disabled ?? true) === false,
        );
        const boxes = [...view.shadowRoot!.querySelectorAll<HTMLInputElement>('[data-bundle-folder]')];
        expect(boxes[0]!.checked).to.equal(true);
        expect(boxes[1]!.checked).to.equal(false);

        boxes[1]!.click();
        await waitFor(() => pushes.length > 1);
        const second = JSON.parse(pushes[pushes.length - 1]!) as { rules: MuteRule[] };
        const updated = second.rules.find((item) => item.id === 'bundle-rule:bundle:7:f');
        expect(updated!.scope).to.deep.equal({ kind: 'folders', folderIds: ['f1', 'f2'] });
    });

    it('deleting a bundle removes only its rule', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:8:d',
                    name: 'Temp',
                    scope: { kind: 'all' },
                    keywords: [{ key: 'sponsored', volume: 'mute' }],
                },
            ]),
        );
        const pushes: string[] = [];
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushes.push(String(init.body));
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: pushes.length, rules: body.rules });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(
            () =>
                pushes.length > 0 &&
                (view.shadowRoot?.querySelector<HTMLButtonElement>('[data-bundle-delete]')?.disabled ?? true) === false,
        );
        expect((JSON.parse(pushes[0]!) as { rules: MuteRule[] }).rules).to.have.length(1);

        view.shadowRoot!.querySelector<HTMLButtonElement>('[data-bundle-delete]')!.click();
        await waitFor(() => pushes.length > 1);
        const after = JSON.parse(pushes[pushes.length - 1]!) as { rules: MuteRule[] };
        expect(after.rules).to.deep.equal([]);
        expect(getScopedItem('times-up:keyword-bundles:v1')).to.equal('[]');
    });

    it('moving a keyword out of mute writes a preference and drops the term', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:6:v',
                    name: 'Volume test',
                    scope: { kind: 'all' },
                    keywords: [{ key: 'ai', volume: 'mute' }],
                },
            ]),
        );
        const pushes: string[] = [];
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushes.push(String(init.body));
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: pushes.length, rules: body.rules });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(
            () =>
                pushes.length > 0 &&
                (view.shadowRoot?.querySelector<HTMLSelectElement>('[data-bundle-volume]')?.disabled ?? true) === false,
        );
        expect((JSON.parse(pushes[0]!) as { rules: MuteRule[] }).rules[0]!.terms).to.deep.equal(['ai']);

        const volume = view.shadowRoot!.querySelector<HTMLSelectElement>('[data-bundle-volume]')!;
        volume.value = 'more';
        volume.dispatchEvent(new Event('change'));
        await waitFor(() => pushes.length > 1);
        const after = JSON.parse(pushes[pushes.length - 1]!) as { rules: MuteRule[] };
        expect(after.rules).to.deep.equal([]);
        const pref = loadKeywordPreferences().find((item) => item.key === 'ai');
        expect(pref?.volume).to.equal('more');
    });

    it('keeps a manual disable when the bundle re-expands on mount', async () => {
        localStorage.setItem(
            'times-up:mute-rules',
            JSON.stringify([
                {
                    id: 'bundle-rule:bundle:5:x',
                    terms: ['stale'],
                    match: 'either',
                    mode: 'plain',
                    enabled: false,
                    scope: { kind: 'all' },
                },
            ]),
        );
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:5:x',
                    name: 'Disabled',
                    scope: { kind: 'all' },
                    keywords: [{ key: 'sponsored', volume: 'mute' }],
                },
            ]),
        );
        let pushed = '';
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushed = String(init.body);
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: 1, rules: body.rules });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(() => pushed !== '');
        const rule = (JSON.parse(pushed) as { rules: MuteRule[] }).rules.find(
            (item) => item.id === 'bundle-rule:bundle:5:x',
        );
        expect(rule).not.to.equal(undefined);
        expect(rule!.enabled).to.equal(false);
        expect(rule!.terms).to.deep.equal(['sponsored']);
    });

    it('does not apply a folder bundle until a folder is picked', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:4:z',
                    name: 'Pending',
                    scope: { kind: 'folders', folderIds: [] },
                    keywords: [{ key: 'sponsored', volume: 'mute' }],
                },
            ]),
        );
        let pushed = '';
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (init?.method === 'PUT') {
                pushed = String(init.body);
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: 1, rules: body.rules });
            }
            if (url.includes('/library/folders'))
                return json({ folders: [{ id: 'f1', title: 'Tech' }], savedSearches: [] });
            if (url.includes('/library/feeds')) return json({ feeds: [] });
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(
            () =>
                (view.shadowRoot?.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')?.disabled ?? true) ===
                false,
        );
        // No dead rule is pushed, and the pending state is visible.
        expect(pushed).to.equal('');
        expect(view.shadowRoot?.textContent).to.contain('Not applied yet');
        expect(JSON.parse(getScopedItem('times-up:keyword-bundles:v1') ?? '[]')).to.have.length(1);

        // Picking a folder applies the bundle.
        const box = view.shadowRoot!.querySelector<HTMLInputElement>('[data-bundle-folder]')!;
        box.checked = true;
        box.dispatchEvent(new Event('change'));
        await waitFor(() => pushed !== '');
        const body = JSON.parse(pushed) as { rules: MuteRule[] };
        expect(body.rules.map((rule) => rule.id)).to.deep.equal(['bundle-rule:bundle:4:z']);
        expect(view.shadowRoot?.textContent).not.to.contain('Not applied yet');
    });

    it('renders a bundle-owned rule read-only with a note', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:6:r',
                    name: 'Owned',
                    scope: { kind: 'all' },
                    keywords: [{ key: 'sponsored', volume: 'mute' }],
                },
            ]),
        );
        let pushed = '';
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushed = String(init.body);
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: 1, rules: body.rules });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(() => pushed !== '');
        const terms = view.shadowRoot!.querySelector<HTMLInputElement>('.rules input[type="text"]')!;
        expect(terms.disabled).to.equal(true);
        expect(view.shadowRoot!.querySelector('.rule-source')?.textContent).to.contain('From a keyword bundle');
        const remove = [...view.shadowRoot!.querySelectorAll<HTMLButtonElement>('.rules button')].find(
            (button) => button.textContent === 'Delete',
        );
        expect(remove!.disabled).to.equal(true);

        // The enable toggle stays live and survives the next expansion.
        const toggle = view.shadowRoot!.querySelector<HTMLInputElement>('.rule-toggle input')!;
        toggle.click();
        await waitFor(() => pushed.includes('"enabled":false'));
        const body = JSON.parse(pushed) as { rules: MuteRule[] };
        expect(body.rules[0]!.enabled).to.equal(false);
    });

    it('does not write promotion preferences on mount', async () => {
        localStorage.setItem(
            'times-up:keyword-bundles:v1',
            JSON.stringify([
                {
                    id: 'bundle:5:p',
                    name: 'Promotions only',
                    scope: { kind: 'all' },
                    keywords: [{ key: 'ai', volume: 'more' }],
                },
            ]),
        );
        globalThis.fetch = async () => json({ version: 0, rules: [] });
        view = mountView();

        await waitFor(
            () =>
                (view.shadowRoot?.querySelector<HTMLButtonElement>('[data-setting="add-bundle"]')?.disabled ?? true) ===
                false,
        );
        // Preferences are written on save through the editor, never on mount.
        expect(loadKeywordPreferences()).to.deep.equal([]);
    });

    it('keeps an orphan bundle rule editable and deletable', async () => {
        // A bundle-rule:* whose bundle is absent on this device (a second
        // device, or a truncated write) must not lock into a read-only row
        // pointing at a panel that holds no such bundle.
        localStorage.setItem(
            'times-up:mute-rules',
            JSON.stringify([
                {
                    id: 'bundle-rule:bundle:gone:1',
                    terms: ['stale'],
                    match: 'either',
                    mode: 'plain',
                    enabled: true,
                    scope: { kind: 'all' },
                },
            ]),
        );
        const pushes: string[] = [];
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === 'PUT') {
                pushes.push(String(init.body));
                const body = JSON.parse(String(init.body)) as { rules: MuteRule[] };
                return json({ version: pushes.length, rules: body.rules });
            }
            return json({ version: 0, rules: [] });
        };
        view = mountView();

        await waitFor(() => pushes.length > 0);
        const terms = view.shadowRoot!.querySelector<HTMLInputElement>('.rules input[type="text"]')!;
        expect(terms.disabled).to.equal(false);
        expect(view.shadowRoot!.querySelector('.rule-source')).to.equal(null);
        const remove = [...view.shadowRoot!.querySelectorAll<HTMLButtonElement>('.rules button')].find(
            (button) => button.textContent === 'Delete',
        )!;
        expect(remove.disabled).to.equal(false);

        remove.click();
        await waitFor(() => pushes.length > 1);
        const after = JSON.parse(pushes[pushes.length - 1]!) as { rules: MuteRule[] };
        expect(after.rules).to.deep.equal([]);
    });
});
