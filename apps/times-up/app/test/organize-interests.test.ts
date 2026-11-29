import './test-setup';
import { expect } from '@esm-bundle/chai';
import { clearInterestImport, renderInterestImport } from '../src/web-components/organize-view/organize-interests';

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('timed out waiting for interest import');
}

const report = {
    count: 3,
    unique: 2,
    duplicates: 1,
    quarantined: 1,
    top: ['Grid storage'],
    quarantinedLabels: ['https://example.com'],
    quarantinedRows: [{ label: 'https://example.com', reason: 'URLs are not follow labels.' }],
};

describe('R1 interest import panel', function () {
    this.timeout(5000);
    const originalFetch = globalThis.fetch;
    let calls: string[] = [];
    let statuses: string[] = [];
    let batchState: 'running' | 'done' | 'stopped';
    let panel: HTMLElement;

    beforeEach(() => {
        clearInterestImport();
        calls = [];
        statuses = [];
        batchState = 'done';
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({ access: 't', refresh: 'r', exp: Math.floor(Date.now() / 1000) + 3600 }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            calls.push(url);
            if (url.includes('/interests/import/preview')) {
                return json({ fingerprint: 'f', topics: report, sources: report, applied: false });
            }
            if (url.includes('/interests/import/b/cancel')) {
                batchState = 'stopped';
                return json({ ok: true });
            }
            if (url.includes('/interests/import/b')) {
                return json({
                    id: 'b',
                    state: batchState,
                    parsed: 3,
                    resolved: batchState === 'done' ? 3 : 1,
                    discovered: 1,
                    failed: 0,
                    pending: batchState === 'done' ? 0 : 2,
                    createdAt: 1,
                    updatedAt: 1,
                });
            }
            if (url.includes('/interests/import')) {
                return json({ fingerprint: 'f', topics: report, sources: report, applied: true, batchId: 'b' });
            }
            return json({});
        };
        panel = renderInterestImport({ status: (text) => statuses.push(text) });
        document.body.appendChild(panel);
    });

    afterEach(() => {
        panel.remove();
        clearInterestImport();
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
    });

    it('previews without writing, shows quarantine reasons, then applies explicitly', async () => {
        const topics = panel.querySelector<HTMLTextAreaElement>('[data-interest-topics]')!;
        const sources = panel.querySelector<HTMLTextAreaElement>('[data-interest-sources]')!;
        topics.value = 'Grid storage\nGrid storage\nhttps://example.com';
        topics.dispatchEvent(new Event('input'));
        sources.value = 'Reuters';
        sources.dispatchEvent(new Event('input'));
        const apply = panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!;
        expect(apply.disabled).to.equal(true);

        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        await waitFor(() => panel.textContent?.includes('URLs are not follow labels.') ?? false);
        expect(calls.length).to.equal(1);
        expect(calls[0]).to.contain('/interests/import/preview');
        expect(apply.disabled).to.equal(false);
        expect(statuses.at(-1)).to.contain('Nothing has been saved');

        apply.click();
        await waitFor(() => statuses.some((text) => text.includes('Imported 2 topics')));
        expect(calls.length).to.equal(3);
        expect(calls[1]).to.contain('/interests/import');
        expect(calls[2]).to.contain('/interests/import/b');
    });

    it('polls progress and cancels without deleting discovered candidates', async () => {
        batchState = 'running';
        const topics = panel.querySelector<HTMLTextAreaElement>('[data-interest-topics]')!;
        topics.value = 'Grid storage';
        topics.dispatchEvent(new Event('input'));
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        await waitFor(() => panel.textContent?.includes('Top labels') ?? false);
        panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!.click();
        await waitFor(() => panel.textContent?.includes('Cancel import') ?? false);
        expect(panel.textContent).to.contain('3 parsed');
        expect(panel.textContent).to.contain('1 resolved');
        panel.querySelector<HTMLButtonElement>('.interest-import-batch button')!.click();
        await waitFor(() => statuses.some((text) => text.includes('Import cancelled')) ?? false);
        expect(statuses.at(-1)).to.contain('Discovered candidates were kept');
    });

    it('editing a reviewed list invalidates the preview', async () => {
        const topics = panel.querySelector<HTMLTextAreaElement>('[data-interest-topics]')!;
        topics.value = 'Grid storage';
        topics.dispatchEvent(new Event('input'));
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        await waitFor(() => panel.textContent?.includes('Top labels') ?? false);
        const apply = panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!;
        expect(apply.disabled).to.equal(false);

        topics.value = 'Batteries';
        topics.dispatchEvent(new Event('input'));
        expect(apply.disabled).to.equal(true);
        expect(panel.querySelector('.interest-import-report')?.textContent).to.equal('');
    });
});
