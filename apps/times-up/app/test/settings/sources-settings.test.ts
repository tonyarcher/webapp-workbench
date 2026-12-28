import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/sources-settings/sources-settings';
import type { SourcesSettings } from '../../src/web-components/sources-settings/sources-settings';

const EXPECTED_SOURCE_ROWS = 3;
const UNAPPROVED_CONFIDENCE = 0.7;
const APPROVED_CONFIDENCE = 0.9;
const UNDO_WINDOW_MS = 600_000;
const SECONDS_PER_HOUR = 3600;
const MILLIS_PER_SECOND = 1000;
import { waitForCondition } from '../async-wait';

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    if (!(await waitForCondition(done))) throw new Error('timed out waiting for sources settings');
}

describe('sources settings', function () {
    const originalFetch = globalThis.fetch;
    let view: SourcesSettings;
    let approved = false;
    let approvalBody: Record<string, unknown> | null = null;

    beforeEach(() => {
        approved = false;
        approvalBody = null;
        localStorage.removeItem('times-up:source-approvals');
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + SECONDS_PER_HOUR,
            }),
        );
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.endsWith('/interests/sources/s1/candidates')) {
                return json({
                    label: 'Reuters',
                    host: 'reuters.com',
                    feeds: [
                        {
                            url: 'https://reuters.com/feed',
                            title: 'Reuters feed',
                            type: 'rss',
                            confidence: 0.9,
                            recentTitles: ['One'],
                            lastPublished: 123,
                        },
                    ],
                });
            }
            if (url.endsWith('/interests/sources/s1/approval-preview')) {
                return json({
                    wouldCreate: true,
                    feedUrl: 'https://reuters.com/feed',
                    title: 'Reuters feed',
                    host: 'reuters.com',
                    reason: 'Create a background source feed',
                    confirmToken: 'approve',
                    undoWindowSeconds: 600,
                });
            }
            if (url.endsWith('/interests/sources/s1/approve')) {
                approvalBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
                approved = true;
                return json({
                    feedId: 'f1',
                    created: true,
                    approvalId: 'approval1',
                    undoUntil: Date.now() + UNDO_WINDOW_MS,
                });
            }
            if (url.endsWith('/interests/sources/approvals/approval1/undo')) {
                approved = false;
                return json({ undone: true });
            }
            if (url.endsWith('/interests/sources')) {
                return json([
                    {
                        id: 's1',
                        label: 'Reuters',
                        key: 'reuters',
                        host: 'reuters.com',
                        feedId: approved ? 'f1' : null,
                        resolved: true,
                        validated: approved,
                        confidence: approved ? APPROVED_CONFIDENCE : UNAPPROVED_CONFIDENCE,
                    },
                    {
                        id: 's2',
                        label: 'BBC',
                        key: 'bbc',
                        host: 'bbc.com',
                        feedId: 'f2',
                        resolved: true,
                        validated: true,
                        confidence: 0.9,
                    },
                    {
                        id: 's3',
                        label: 'Skipped Source',
                        key: 'skipped',
                        host: 'skipped.example.com',
                        feedId: null,
                        resolved: true,
                        validated: false,
                        confidence: 0.5,
                        skippedAt: 123,
                        skipReason: 'not relevant',
                    },
                ]);
            }
            return json({});
        };
        view = document.createElement('sources-settings') as SourcesSettings;
        document.body.appendChild(view);
    });

    afterEach(() => {
        view.remove();
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        localStorage.removeItem('times-up:source-approvals');
    });

    it('renders a separate source list with profile status', async () => {
        await waitFor(() => view.shadowRoot?.textContent?.includes('Your sources (3)') ?? false);
        const root = view.shadowRoot!;
        expect(root.querySelector('h3')?.textContent).to.equal('Sources');
        expect(root.querySelectorAll('.source-row').length).to.equal(EXPECTED_SOURCE_ROWS);
        expect(root.querySelectorAll('.source-row')[0]?.textContent).to.contain('Reuters');
        expect(root.querySelectorAll('.source-row')[0]?.textContent).to.contain('Publisher resolved');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('BBC');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('Feed linked');
        expect(root.querySelectorAll('.source-row')[1]?.textContent).to.contain('bbc.com');
        expect(root.querySelectorAll('.source-row')[2]?.textContent).to.contain('Candidate skipped');
        expect(root.querySelector('.interest')).to.equal(null);
    });

    it('discovers feeds and subscribes only after explicit approval', async () => {
        await waitFor(() => view.shadowRoot?.textContent?.includes('Your sources (3)') ?? false);
        const root = view.shadowRoot!;
        const find = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent?.trim() === 'Find feeds',
        );
        expect(find).to.not.equal(undefined);
        find!.click();
        await waitFor(() => root.textContent?.includes('Reuters feed') ?? false);

        const radio = root.querySelector<HTMLInputElement>('input[type="radio"]')!;
        radio.click();
        const preview = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent?.trim() === 'Preview approval',
        );
        expect(preview).to.not.equal(undefined);
        preview!.click();
        await waitFor(() => root.textContent?.includes('Create a background source feed') ?? false);
        const approve = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent?.trim() === 'Use this source',
        );
        expect(approve).to.not.equal(undefined);
        approve!.click();
        await waitFor(
            () =>
                (view.shadowRoot?.textContent?.includes('Source approved: Reuters') ?? false) &&
                (view.shadowRoot?.querySelectorAll('.source-row')[0]?.textContent?.includes('Feed linked') ?? false),
        );

        expect(approvalBody).to.deep.equal({
            feedUrl: 'https://reuters.com/feed',
            title: 'Reuters feed',
            confirm: 'approve',
        });
        expect(view.shadowRoot?.querySelectorAll('.source-row')[0]?.textContent).to.contain('Feed linked');
        const undo = [...view.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find(
            (button) => button.textContent?.trim() === 'Undo approval',
        );
        expect(undo).to.not.equal(undefined);
        undo!.click();
        await waitFor(
            () =>
                (view.shadowRoot?.textContent?.includes('Source approval undone: Reuters') ?? false) &&
                !(view.shadowRoot?.querySelectorAll('.source-row')[0]?.textContent?.includes('Feed linked') ?? false),
        );
        expect(view.shadowRoot?.querySelectorAll('.source-row')[0]?.textContent).not.to.contain('Feed linked');
    });
});
