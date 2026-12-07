import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    clearInterestImportState,
    createInterestImportState,
    renderInterestImport,
    type InterestImportState,
} from '../../src/web-components/organize-view/organize-interests';

const EXPECTED_REVIEW_ROW_COUNT = 4;
const RESOLVED_INTEREST_COUNT = 3;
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

interface ImportCall {
    url: string;
    body: Record<string, unknown> | null;
}

describe('R20 interest import workbench', function () {
    const originalFetch = globalThis.fetch;
    let calls: ImportCall[] = [];
    let statuses: string[] = [];
    let batchState: 'running' | 'done' | 'stopped';
    let delayImport: boolean;
    let state: InterestImportState;
    let panel: HTMLElement;

    beforeEach(() => {
        state = createInterestImportState();
        calls = [];
        statuses = [];
        batchState = 'done';
        delayImport = false;
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
            }),
        );
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const raw = init?.body;
            calls.push({
                url,
                body: raw && typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : null,
            });
            if (url.includes('/interests/import/preview')) {
                return json({ fingerprint: 'f', topics: report, sources: report, applied: false });
            }
            if (url.includes('/interests/import/b/cancel')) {
                batchState = 'stopped';
                return json({ ok: true });
            }
            if (url.endsWith('/interests/import/b/results')) {
                return json([
                    {
                        id: 'source-1',
                        label: 'Reuters',
                        host: 'reuters.com',
                        feedId: null,
                        resolved: true,
                        validated: false,
                        confidence: 0.7,
                        lastCheckedAt: 1,
                        nextAttemptAt: null,
                        skippedAt: null,
                        skipReason: null,
                    },
                ]);
            }
            if (url.includes('/interests/import/b')) {
                return json({
                    id: 'b',
                    state: batchState,
                    parsed: 3,
                    resolved: batchState === 'done' ? RESOLVED_INTEREST_COUNT : 1,
                    discovered: 1,
                    failed: 0,
                    pending: batchState === 'done' ? 0 : 2,
                    createdAt: 1,
                    updatedAt: 1,
                });
            }
            if (url.includes('/interests/import')) {
                if (delayImport) {
                    return await new Promise<Response>((_resolve, reject) => {
                        if (init?.signal?.aborted) {
                            reject(new DOMException('Aborted', 'AbortError'));
                            return;
                        }
                        init?.signal?.addEventListener('abort', () =>
                            reject(new DOMException('Aborted', 'AbortError')),
                        );
                    });
                }
                return json({ fingerprint: 'f', topics: report, sources: report, applied: true, batchId: 'b' });
            }
            if (url.includes('/interests/add')) return json({ id: 'manual-1' });
            return json({});
        };
        const host: { status(text: string): void } = {
            status: (text) => {
                statuses.push(text);
                const next = renderInterestImport(host, state);
                panel.replaceWith(next);
                panel = next;
            },
        };
        panel = renderInterestImport(host, state);
        document.body.appendChild(panel);
    });

    afterEach(() => {
        panel.remove();
        clearInterestImportState(state);
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
    });

    it('reviews without writing and applies only approved rows', async () => {
        setText('topics', 'Grid storage\nGrid storage\nhttps://example.com\n123');
        setText('sources', 'Reuters');
        expect(panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!.disabled).to.equal(true);

        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        await waitFor(() => panel.querySelectorAll('.interest-review-row').length === EXPECTED_REVIEW_ROW_COUNT);
        expect(calls.length).to.equal(0);
        expect(statuses.at(-1)).to.contain('Nothing has been saved');
        const apply = applyButton();
        expect(apply.disabled).to.equal(false);
        expect(panel.textContent).to.contain('URLs are not follow labels.');
        expect(panel.textContent).to.contain('Digits-only labels are not useful follows.');

        rowButton('Grid storage', 'skip')!.click();
        rowButton('https://example.com', 'accept')!.click();
        apply.click();
        await waitFor(() => statuses.some((text) => text.includes('Added 1 quarantine overrides')));

        const importCall = calls.find((call) => call.url.includes('/interests/import') && !call.url.includes('/batch'));
        expect(importCall?.body).to.deep.equal({ topics: '', sources: 'Reuters' });
        const addCall = calls.find((call) => call.url.includes('/interests/add'));
        expect(addCall?.body).to.deep.equal({ kind: 'TOPIC', label: 'https://example.com' });
        expect(calls.some((call) => call.url.includes('/interests/import/preview'))).to.equal(false);
        const batchCall = calls.find((call) => call.url.includes('/interests/import/b'));
        expect(batchCall?.url).to.contain('/interests/import/b');
    });

    it('bulk accepts by kind, filters rows, and moves focus with the keyboard', async () => {
        setText('topics', 'Energy\nBatteries\nhttps://example.com');
        setText('sources', 'Reuters');
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        rowButton('Energy', 'skip')!.click();
        expect(rowButton('Energy', 'skip')?.getAttribute('aria-pressed')).to.equal('true');

        [...panel.querySelectorAll<HTMLButtonElement>('.interest-review-bulk button')][0]!.click();
        expect(rowButton('Energy', 'accept')?.getAttribute('aria-pressed')).to.equal('true');
        const filter = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
        filter.focus();
        filter.value = 'reuters';
        filter.dispatchEvent(new Event('input'));
        expect(panel.querySelectorAll('.interest-review-row').length).to.equal(1);
        expect(panel.textContent).to.contain('Reuters');
        const currentFilter = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
        expect(document.activeElement === currentFilter).to.equal(true);

        currentFilter.value = '';
        currentFilter.dispatchEvent(new Event('input'));
        const list = panel.querySelector<HTMLElement>('.interest-review-list')!;
        list.focus();
        list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        const buttons = panel.querySelectorAll<HTMLButtonElement>('[data-review-action]');
        const first = buttons[0];
        expect(Boolean(first && document.activeElement === first)).to.equal(true);
        first?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(Boolean(buttons[1] && document.activeElement === buttons[1])).to.equal(true);
    });

    it('supports override-only imports without creating a batch', async () => {
        setText('topics', '123');
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        rowButton('123', 'accept')!.click();
        panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!.click();

        await waitFor(() => statuses.some((text) => text.includes('Added 1 quarantine overrides')));
        expect(calls.length).to.equal(1);
        expect(calls[0]?.url).to.contain('/interests/add');
        expect(calls[0]?.body).to.deep.equal({ kind: 'TOPIC', label: '123' });
    });

    it('cancels a queued request before a batch starts', async () => {
        delayImport = true;
        setText('topics', 'Energy');
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!.click();
        panel.querySelector<HTMLButtonElement>('[data-interest-cancel]')!.click();

        await waitFor(() => statuses.some((text) => text.includes('Import cancelled')));
        expect(calls.length).to.equal(1);
        expect(calls[0]?.url).to.contain('/interests/import');
        expect(calls.some((call) => call.url.includes('/interests/import/b'))).to.equal(false);
    });

    it('polls batch-scoped progress and cancels without deleting discovered candidates', async () => {
        batchState = 'running';
        setText('topics', 'Grid storage');
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!.click();
        await waitFor(() => panel.querySelector('.interest-import-batch')?.textContent?.includes('3 parsed') ?? false);
        expect(panel.textContent).to.contain('3 parsed');
        expect(panel.textContent).to.contain('1 resolved');
        expect(panel.textContent).to.contain('Partial results');
        expect(panel.textContent).to.contain('Reuters');
        expect(calls.some((call) => call.url.endsWith('/interests/import/b/results'))).to.equal(true);
        expect(calls.find((call) => call.url.includes('/interests/import/b'))?.url).to.contain('/interests/import/b');
        panel.querySelector<HTMLButtonElement>('.interest-import-batch button')!.click();
        await waitFor(() => statuses.some((text) => text.includes('Import cancelled')) ?? false);
        expect(statuses.at(-1)).to.contain('Discovered candidates were kept');
    });

    it('pauses polling while hidden and resumes when visible', async () => {
        batchState = 'running';
        setText('topics', 'Grid storage');
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!.click();
        await waitFor(() => panel.querySelector('.interest-import-batch')?.textContent?.includes('3 parsed') ?? false);
        const statusCalls = () => calls.filter((call) => call.url.endsWith('/interests/import/b')).length;
        const before = statusCalls();
        const descriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
        let hidden = true;
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => (hidden ? 'hidden' : 'visible'),
        });
        try {
            document.dispatchEvent(new Event('visibilitychange'));
            expect(state.pollTimer).to.equal(null);
            hidden = false;
            document.dispatchEvent(new Event('visibilitychange'));
            await waitFor(() => statusCalls() > before);
        } finally {
            if (descriptor) Object.defineProperty(document, 'visibilityState', descriptor);
            else Reflect.deleteProperty(document, 'visibilityState');
        }
    });

    it('editing a reviewed list invalidates the review', () => {
        setText('topics', 'Grid storage');
        panel.querySelector<HTMLButtonElement>('[data-interest-preview]')!.click();
        expect(applyButton().disabled).to.equal(false);

        setText('topics', 'Batteries');
        expect(applyButton().disabled).to.equal(true);
        expect(panel.querySelector('.interest-import-report')?.textContent).to.equal('');
    });

    function setText(kind: 'topics' | 'sources', value: string): void {
        const input = panel.querySelector<HTMLTextAreaElement>(`[data-interest-${kind}]`)!;
        input.value = value;
        input.dispatchEvent(new Event('input'));
    }

    function applyButton(): HTMLButtonElement {
        return panel.querySelector<HTMLButtonElement>('[data-interest-apply]')!;
    }

    function rowButton(label: string, action: string): HTMLButtonElement | null {
        const row = [...panel.querySelectorAll<HTMLElement>('.interest-review-row')].find((item) =>
            item.querySelector('.interest-review-label')?.textContent?.startsWith(label),
        );
        return row?.querySelector<HTMLButtonElement>(`[data-review-action="${action}"]`) ?? null;
    }
});
