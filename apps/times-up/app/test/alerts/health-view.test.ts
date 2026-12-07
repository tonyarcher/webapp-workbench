import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/health-view/health-view';

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

describe('health view undo', () => {
    let el: any;
    let origFetch: typeof fetch;
    let origConfirm: any;
    beforeEach(() => {
        origFetch = window.fetch;
        origConfirm = (window as any).confirm;
        (window as any).confirm = () => true;
        window.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            const json = (v: unknown) =>
                new Response(JSON.stringify(v), { status: 200, headers: { 'Content-Type': 'application/json' } });
            if (url.includes('/library/folders')) return json([]);
            if (url.includes('/library/feeds'))
                return json([
                    {
                        id: 'f1',
                        title: 'Dead Feed',
                        url: 'https://x/feed',
                        folderIds: [],
                        unread: 0,
                        addedAt: 1,
                        consecutiveFailures: 3,
                        status: 'unreachable',
                    },
                ]);
            if (url.includes('/library/recent')) return json({ feeds: { f1: 0 } });
            if (url.includes('/feeds/batch') || url.includes('/feeds/')) return json({ ok: true });
            if (url.includes('/articles')) return json({ items: [], nextCursor: null });
            return json({});
        };
    });
    afterEach(() => {
        window.fetch = origFetch;
        (window as any).confirm = origConfirm;
        el?.remove();
        el = undefined;
    });

    it('shows undo status after bulk removal', async () => {
        el = document.createElement('health-view');
        document.body.appendChild(el);
        await nextFrame();
        await nextFrame();
        await nextFrame();
        await nextFrame();
        // Inject state directly to test undo UI path deterministically.
        el.rows = [
            { feed: { id: 'f1', title: 'Dead Feed' }, kind: 'unreachable', ageDays: 1, recent: 0, suggestion: 'x' },
        ];
        el.selected = new Set(['f1']);
        el.pendingRemoval = null;
        await el.removeSelected();
        await nextFrame();
        const sr = el.shadowRoot as ShadowRoot;
        expect(sr.textContent).to.contain('Undo');
        expect(sr.textContent).to.contain('Removed 1 feed');
    });
});
