import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/interests-settings/interest-editor';
import type { InterestEditor } from '../../src/web-components/interests-settings/interest-editor';

const EXPECTED_ROW_COUNT = 3;
const TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 20;
const TEST_DEADLINE_MS = 300000;

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + TEST_DEADLINE_MS;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error('timed out waiting for interest editor');
}

describe('R25 interest editor', function () {
    const originalFetch = globalThis.fetch;
    const originalPrompt = window.prompt;
    let view: InterestEditor;
    let interests: Array<Record<string, unknown>>;
    let lastEdit: Record<string, unknown> | null;

    beforeEach(() => {
        interests = [
            { id: 'i1', kind: 'TOPIC', label: 'Energy', key: 'energy', weight: 1, origin: 'import', enabled: true },
            { id: 'i2', kind: 'TOPIC', label: 'Grid', key: 'grid', weight: 2, origin: 'import', enabled: true },
        ];
        lastEdit = null;
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
            }),
        );
        window.prompt = () => 'duplicate';
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.endsWith('/interests/sources')) return json([]);
            if (url.endsWith('/interests/edit')) {
                lastEdit = JSON.parse(String(init?.body)) as Record<string, unknown>;
                const row = interests.find((item) => item['id'] === lastEdit?.['id']);
                if (row) Object.assign(row, lastEdit);
                return json({ ok: true });
            }
            if (url.endsWith('/interests/add')) {
                const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
                interests.push({
                    id: 'i3',
                    ...body,
                    key: String(body['label']).toLowerCase(),
                    weight: 1,
                    origin: 'manual',
                    enabled: true,
                });
                return json({ id: 'i3' });
            }
            if (url.endsWith('/interests/merge')) {
                const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
                interests = interests.filter((item) => item['id'] !== body['id']);
                return json({ ok: true });
            }
            if (url.endsWith('/interests/forget')) {
                const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
                interests = interests.filter((item) => item['id'] !== body['id']);
                return json({ ok: true });
            }
            if (url.endsWith('/interests')) return json(interests);
            return json({});
        };
        view = document.createElement('interest-editor') as InterestEditor;
        document.body.appendChild(view);
    });

    afterEach(() => {
        view.remove();
        globalThis.fetch = originalFetch;
        window.prompt = originalPrompt;
        localStorage.removeItem('times-up.auth.tokens');
    });

    it('edits label weight and kind', async () => {
        await waitFor(() => view.shadowRoot?.querySelectorAll('.row').length === 2);
        const root = view.shadowRoot!;
        [...root.querySelectorAll<HTMLButtonElement>('button')]
            .find((button) => button.textContent === 'Edit')!
            .click();
        const inputs = root.querySelectorAll<HTMLInputElement>('.editor input');
        inputs[0]!.value = 'Power';
        inputs[0]!.dispatchEvent(new Event('input'));
        inputs[1]!.value = '3.5';
        inputs[1]!.dispatchEvent(new Event('input'));
        [...root.querySelectorAll<HTMLButtonElement>('button')]
            .find((button) => button.textContent === 'Save')!
            .click();
        await waitFor(() => root.textContent?.includes('Power') ?? false);
        expect(lastEdit).to.deep.equal({ id: 'i1', label: 'Power', weight: 3.5, kind: 'TOPIC', enabled: true });
    });

    it('adds a manual interest', async () => {
        await waitFor(() => view.shadowRoot?.querySelectorAll('.row').length === 2);
        const root = view.shadowRoot!;
        const input = root.querySelector<HTMLInputElement>('.fields input')!;
        input.value = 'Batteries';
        input.dispatchEvent(new Event('input'));
        root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await waitFor(() => root.querySelectorAll('.row').length === EXPECTED_ROW_COUNT);
        expect(root.textContent).to.contain('Batteries');
    });

    it('merges and forgets with a reason', async () => {
        await waitFor(() => view.shadowRoot?.querySelectorAll('.row').length === 2);
        const root = view.shadowRoot!;
        [...root.querySelectorAll<HTMLButtonElement>('button')]
            .find((button) => button.textContent === 'Edit')!
            .click();
        const target = root.querySelectorAll<HTMLSelectElement>('.editor select')[1]!;
        target.value = 'i2';
        target.dispatchEvent(new Event('change'));
        [...root.querySelectorAll<HTMLButtonElement>('button')]
            .find((button) => button.textContent === 'Merge')!
            .click();
        await waitFor(() => root.querySelectorAll('.row').length === 1);

        [...root.querySelectorAll<HTMLButtonElement>('button')]
            .find((button) => button.textContent === 'Edit')!
            .click();
        [...root.querySelectorAll<HTMLButtonElement>('button')]
            .find((button) => button.textContent === 'Forget')!
            .click();
        await waitFor(() => root.querySelectorAll('.row').length === 0);
    });
});
