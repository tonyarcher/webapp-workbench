// S4: app icon badge. Stubs the browser badge API and the favicon link so the
// service can be exercised in a real browser without an installed PWA.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    APP_BADGE_CAP,
    applyAppBadge,
    badgeLabel,
    badgeValue,
    totalUnreadFromLibrary,
} from '../../src/services/alerts/app-badge';

const SETTLE_DELAY_MS = 20;
const DEADLINE_MS = 200000;
const NEXT_BADGE_COUNT = 7;
const SMALL_BADGE_COUNT = 5;
const OVER_CAP_BADGE_COUNT = 200;
const SAMPLE_BADGE_COUNT = 42;
const OVER_CAP_BADGE_COUNT_2 = 150;
const OVER_CAP_BADGE_COUNT_3 = 150;
const TOTAL_UNREAD = 5;

describe('app-badge service', () => {
    let calls: Array<{ method: string; value?: number | undefined }>;
    let originalSet: unknown;
    let originalClear: unknown;

    beforeEach(() => {
        calls = [];
        const nav = navigator as unknown as {
            setAppBadge?: (n?: number) => Promise<void>;
            clearAppBadge?: () => Promise<void>;
        };
        originalSet = nav.setAppBadge;
        originalClear = nav.clearAppBadge;
        nav.setAppBadge = async (n?: number) => {
            calls.push({ method: 'set', value: n });
        };
        nav.clearAppBadge = async () => {
            calls.push({ method: 'clear' });
        };
    });

    afterEach(() => {
        const nav = navigator as unknown as { setAppBadge?: unknown; clearAppBadge?: unknown };
        nav.setAppBadge = originalSet;
        nav.clearAppBadge = originalClear;
    });

    it('sums feed unread counts', () => {
        expect(totalUnreadFromLibrary({ feeds: [{ unread: 2 }, { unread: 3 }] })).to.equal(TOTAL_UNREAD);
        expect(totalUnreadFromLibrary(null)).to.equal(0);
    });

    it('caps the badge value at 99', () => {
        expect(badgeValue(OVER_CAP_BADGE_COUNT_3)).to.equal(APP_BADGE_CAP);
        expect(badgeLabel(OVER_CAP_BADGE_COUNT_2)).to.equal('99+');
    });

    it('calls setAppBadge with the capped count', async () => {
        await applyAppBadge(SAMPLE_BADGE_COUNT);
        expect(calls).to.deep.equal([{ method: 'set', value: 42 }]);
    });

    it('clears the badge when the total is zero', async () => {
        await applyAppBadge(0);
        expect(calls).to.deep.equal([{ method: 'clear' }]);
    });

    it('caps a large total before calling setAppBadge', async () => {
        await applyAppBadge(OVER_CAP_BADGE_COUNT);
        expect(calls).to.deep.equal([{ method: 'set', value: APP_BADGE_CAP }]);
    });
});

describe('app-badge favicon fallback', () => {
    // A 1x1 PNG. Real Chromium decodes it, so the canvas path runs for real.
    const ICON =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    let link: HTMLLinkElement;
    let originalSet: unknown;
    let originalClear: unknown;

    beforeEach(() => {
        const nav = navigator as unknown as { setAppBadge?: unknown; clearAppBadge?: unknown };
        originalSet = nav.setAppBadge;
        originalClear = nav.clearAppBadge;
        nav.setAppBadge = undefined;
        nav.clearAppBadge = undefined;
        link = document.createElement('link');
        link.rel = 'icon';
        link.href = ICON;
        document.head.append(link);
    });

    afterEach(() => {
        const nav = navigator as unknown as { setAppBadge?: unknown; clearAppBadge?: unknown };
        nav.setAppBadge = originalSet;
        nav.clearAppBadge = originalClear;
        link.remove();
    });

    async function waitForDrawnIcon(): Promise<string> {
        const deadline = Date.now() + DEADLINE_MS;
        while (Date.now() < deadline) {
            if (link.href !== ICON) return link.href;
            await new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY_MS));
        }
        throw new Error('the canvas fallback never replaced the favicon');
    }

    it('restores the shipped icon when the count clears', async () => {
        await applyAppBadge(SMALL_BADGE_COUNT);
        const badged = await waitForDrawnIcon();
        expect(badged.startsWith('data:image/png')).to.equal(true);
        await applyAppBadge(0);
        expect(link.href).to.equal(ICON);
    });

    it('redraws each count from the shipped icon instead of stacking', async () => {
        await applyAppBadge(SMALL_BADGE_COUNT);
        const first = await waitForDrawnIcon();
        await applyAppBadge(NEXT_BADGE_COUNT);
        const deadline = Date.now() + DEADLINE_MS;
        while (Date.now() < deadline && link.href === first) {
            await new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY_MS));
        }
        expect(link.href).to.not.equal(first);
        await applyAppBadge(0);
        expect(link.href).to.equal(ICON);
    });
});
