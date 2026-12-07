import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/mute-filters-view/mute-filters-view';
import type { MuteFiltersView } from '../../src/web-components/mute-filters-view/mute-filters-view';
import type { MuteRule } from '../../src/services/filters/mute-rules';
import { removeScopedItem } from '../../src/services/account-scope';

const TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 20;
const TEST_DEADLINE_MS = 300000;

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + TEST_DEADLINE_MS;
    while (!done() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    expect(done()).to.equal(true);
}

function clearMuteStorage(): void {
    removeScopedItem('times-up:mute-rules');
    removeScopedItem('times-up:mute-version');
    localStorage.removeItem('times-up:mute-rules');
    localStorage.removeItem('times-up:mute-version');
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (key.includes(':mute-rules') || key.includes(':mute-version'))) localStorage.removeItem(key);
    }
}

const local: MuteRule[] = [
    { id: 'local', terms: ['local'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
];
const remote: MuteRule[] = [
    { id: 'remote', terms: ['server'], match: 'either', mode: 'plain', enabled: true, scope: { kind: 'all' } },
];

describe('mute filter sync', function () {
    const originalFetch = globalThis.fetch;
    let view: MuteFiltersView;

    beforeEach(() => {
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
            }),
        );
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
        view = document.createElement('mute-filters-view') as MuteFiltersView;
        document.body.appendChild(view);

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
        view = document.createElement('mute-filters-view') as MuteFiltersView;
        document.body.appendChild(view);

        await waitFor(() => view.shadowRoot?.textContent?.includes('Local and server mute rules differ.') ?? false);
        const useServer = [...view.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent === 'Use server rules',
        );
        useServer!.click();

        expect(view.shadowRoot!.querySelector<HTMLInputElement>('input[type="text"]')?.value).to.equal('server');
        expect(view.shadowRoot?.textContent).to.contain('Server mute rules loaded.');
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
        view = document.createElement('mute-filters-view') as MuteFiltersView;
        document.body.appendChild(view);

        await waitFor(
            () => (view.shadowRoot?.querySelector('input[type="text"]') as HTMLInputElement | null)?.value === 'local',
        );
        expect(view.shadowRoot?.textContent).not.to.contain('Local and server mute rules differ.');
    });
});
