import './test-setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/shared-board-view/shared-board-view';
import type { SharedBoardView } from '../src/web-components/shared-board-view/shared-board-view';

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + 3000;
    while (!done() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(done()).to.equal(true);
}

const shared = {
    title: 'Gift ideas',
    entries: [
        {
            id: 'e1',
            articleId: 'a1',
            title: 'Grid batteries',
            link: 'https://example.com/grid',
            author: 'Ada',
            summary: 'A summary.',
            note: 'Buy this one.',
            addedAt: 1000,
        },
    ],
};

describe('shared board view', function () {
    this.timeout(5000);
    const originalFetch = globalThis.fetch;
    let view: SharedBoardView;

    afterEach(() => {
        view?.remove();
        globalThis.fetch = originalFetch;
    });

    it('renders a shared board without auth', async () => {
        let authed = false;
        globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
            const headers = (init?.headers ?? {}) as Record<string, string>;
            if (headers['Authorization']) authed = true;
            expect(headers['X-Api-Version']).to.equal('1');
            return json(shared);
        };
        view = document.createElement('shared-board-view') as SharedBoardView;
        document.body.appendChild(view);
        view.shareToken = 'tok123';

        await waitFor(() => view.shadowRoot?.textContent?.includes('Gift ideas') ?? false);
        expect(view.shadowRoot?.textContent).to.contain('Grid batteries');
        expect(view.shadowRoot?.textContent).to.contain('Note: Buy this one.');
        expect(view.shadowRoot?.querySelector('a[href="https://example.com/grid"]')).to.not.equal(null);
        expect(authed).to.equal(false);
    });

    it('shows an error for revoked links', async () => {
        globalThis.fetch = async () => json({ error: 'shared board not found' }, 404);
        view = document.createElement('shared-board-view') as SharedBoardView;
        document.body.appendChild(view);
        view.shareToken = 'revoked';

        await waitFor(() => view.shadowRoot?.textContent?.includes('invalid or was revoked') ?? false);
    });
});
