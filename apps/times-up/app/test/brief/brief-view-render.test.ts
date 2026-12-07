import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/brief-view/brief-view';
import { getScopedItem, removeScopedItem, setScopedItem } from '../../src/services/account-scope';
import { setActiveAccount } from '../../src/db/db';

const EXPECTED_SOURCE_COUNT = 6;
const EXPECTED_EXCERPT_COUNT_9 = 9;
const EXPECTED_EXCERPT_COUNT = 5;
const EXPECTED_SOURCES_COUNT = 3;
const EXCERPT_COUNT = 18;
const EXPECTED_KEY_EXCERPT_COUNT = 3;
const TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 20;
const TEST_DEADLINE_MS = 500000;
const EXCERPT_ID_6 = 6;
const EXCERPT_ID_5 = 5;
const EXCERPT_ID_4 = 4;
const EXCERPT_ID_3 = 3;
const ARTICLE_ID_6 = 6;
const ARTICLE_ID_5 = 5;
const ARTICLE_ID_4 = 4;
const ARTICLE_ID_3 = 3;
const THIRD_SECTION_ID = 3;

const edition = {
    id: 'e1',
    status: 'ready',
    generatedAt: 1,
    windowHours: 24,
    model: 'test',
    sections: [1, 2, THIRD_SECTION_ID].map((n) => ({
        id: `s${n}`,
        title: `Section ${n}`,
        topic: `Topic ${n}`,
        summary: `Why section ${n} matters`,
        articleIds: [1, 2, ARTICLE_ID_3, ARTICLE_ID_4, ARTICLE_ID_5, ARTICLE_ID_6].map((i) => `s${n}-a${i}`),
        excerpts: [1, 2, EXCERPT_ID_3, EXCERPT_ID_4, EXCERPT_ID_5, EXCERPT_ID_6].map((i) => ({
            articleId: `s${n}-a${i}`,
            title: `Source ${n}-${i}`,
            text: `Excerpt ${n}-${i}`,
            ...(i === 1 ? { score: 0.9 } : {}),
        })),
        scores: { worthy: n / 10, interest: n / 10, newness: 0.1, popularity: 0.1 },
    })),
};

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + TEST_DEADLINE_MS;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error('timed out waiting for brief view');
}

describe('brief view tiers', function () {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
        setActiveAccount('test-user');
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
            }),
        );
        removeScopedItem('times-up:brief-tier');
        localStorage.removeItem('times-up:brief-expanded-sections');
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/editions?')) {
                return json({ editions: [{ id: 'e1', status: 'ready', generatedAt: 1, windowHours: 24 }] });
            }
            if (url.includes('/editions/e1')) return json(edition);
            return json({});
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        removeScopedItem('times-up:brief-tier');
        localStorage.removeItem('times-up:brief-expanded-sections');
        setActiveAccount(null);
    });

    it('renders five cited excerpts in the default minute tier', async () => {
        const view = document.createElement('brief-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot?.querySelectorAll('.excerpt').length === EXPECTED_EXCERPT_COUNT);
            const root = view.shadowRoot!;
            expect(root.querySelector('.excerpt')?.textContent).to.contain('Source 3-1');
            expect(root.querySelectorAll('.key-excerpt').length).to.equal(EXPECTED_KEY_EXCERPT_COUNT);
            expect(root.querySelector('.key-excerpt')?.textContent).to.equal('Key excerpt');
            const pressed = [...root.querySelectorAll<HTMLButtonElement>('.tier')].filter(
                (button) => button.getAttribute('aria-pressed') === 'true',
            );
            expect(pressed.length).to.equal(1);
            expect(pressed[0]?.textContent).to.equal('The minute');
        } finally {
            view.remove();
        }
    });

    it('switches depth without losing cited sources', async () => {
        const view = document.createElement('brief-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot?.querySelectorAll('.excerpt').length === EXPECTED_EXCERPT_COUNT);
            const root = view.shadowRoot!;
            const buttons = [...root.querySelectorAll<HTMLButtonElement>('.tier')];
            const five = buttons.find((button) => button.textContent === 'Five minutes');
            const deep = buttons.find((button) => button.textContent === 'Deep read');
            expect(five).to.not.equal(undefined);
            expect(deep).to.not.equal(undefined);

            five?.click();
            await waitFor(() => root.querySelectorAll('.excerpt').length === EXPECTED_EXCERPT_COUNT_9);
            // K1: tier text is cited excerpts only; no generated `section-summary` in tiers.
            expect(root.querySelectorAll('.section-summary').length).to.equal(0);
            expect(getScopedItem('times-up:brief-tier')).to.equal('five');

            deep?.click();
            await waitFor(() => root.querySelectorAll('.excerpt').length === EXCERPT_COUNT);
            expect(root.querySelectorAll('.sources').length).to.equal(EXPECTED_SOURCES_COUNT);
            expect(root.querySelector('.source')?.textContent).to.equal('Source 3-1');
            expect(getScopedItem('times-up:brief-tier')).to.equal('deep');
        } finally {
            view.remove();
        }
    });

    it('expands a section into its source rows and remembers it', async () => {
        const view = document.createElement('brief-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot?.querySelectorAll('.excerpt').length === EXPECTED_EXCERPT_COUNT);
            const root = view.shadowRoot!;
            const five = [...root.querySelectorAll<HTMLButtonElement>('.tier')].find(
                (button) => button.textContent === 'Five minutes',
            );
            five?.click();
            await waitFor(() => root.querySelectorAll('.excerpt').length === EXPECTED_EXCERPT_COUNT_9);
            expect(root.querySelectorAll('.sources').length).to.equal(0);
            const toggle = root.querySelector<HTMLButtonElement>('.section-sources-toggle');
            expect(toggle?.textContent).to.equal('Show sources');
            toggle?.click();
            await waitFor(() => root.querySelectorAll('.sources').length === 1);
            expect(root.querySelectorAll('.source').length).to.equal(EXPECTED_SOURCE_COUNT);
            expect(localStorage.getItem('times-up:brief-expanded-sections')).to.contain('s3');
            const openedToggle = root.querySelector<HTMLButtonElement>('.section-sources-toggle');
            expect(openedToggle?.textContent).to.equal('Hide sources');
            expect(openedToggle?.getAttribute('aria-label')).to.contain('Topic 3');
            expect(root.activeElement).to.equal(openedToggle);
            expect(openedToggle?.getAttribute('aria-controls')).to.equal(root.querySelector('.sources')?.id);
            openedToggle?.click();
            await waitFor(() => root.querySelectorAll('.sources').length === 0);
        } finally {
            view.remove();
        }
    });

    it('restores expanded sections from local storage', async () => {
        setScopedItem('times-up:brief-tier', 'five');
        localStorage.setItem('times-up:brief-expanded-sections', JSON.stringify(['s3']));
        const view = document.createElement('brief-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot?.querySelectorAll('.sources').length === 1);
            expect(view.shadowRoot?.querySelectorAll('.source').length).to.equal(EXPECTED_SOURCE_COUNT);
        } finally {
            view.remove();
        }
    });
});
