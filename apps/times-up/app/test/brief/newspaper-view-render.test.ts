import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/newspaper-view/newspaper-view';
import { partitionLead } from '../../src/web-components/newspaper-view/partition-lead';
import { formatDate } from '../../src/packages/util/dates';
import { setActiveAccount } from '../../src/db/db';
import type { EditionSection } from '../../src/packages/core/types';

const EXPECTED_GRID_CARDS = 2;
const EXPECTED_LEAD_EXCERPTS = 2;
const EXPECTED_RANKED_ROWS = 2;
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
const BODY_WORDS = 530;
const EXPECTED_READ_MINUTES = '2 min';

const MS_PER_HOUR = 3_600_000;
const GENERATED_AT_HOURS_AGO = 2;
const generatedAt = Date.now() - GENERATED_AT_HOURS_AGO * MS_PER_HOUR;

const edition = {
    id: 'e1',
    status: 'ready',
    generatedAt,
    windowHours: 24,
    model: 'test',
    opinion: 'Our editorial view on today.',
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
        })),
    })),
};

const correction = {
    articleId: 'c1',
    title: 'Correction: story updated',
    kind: 'correction',
    matched: 'correction:',
    snippet: 'An earlier version misstated the date.',
    publishedAt: generatedAt,
    feedTitle: 'Example Feed',
};

const rankedArticles = [1, 2].map((n) => ({
    id: `r${n}`,
    feedId: 'f1',
    guid: `g${n}`,
    title: `Ranked story ${n === 1 ? 'one' : 'two'}`,
    link: `https://example.com/story-${n}`,
    published: generatedAt,
    fetchedAt: generatedAt,
    read: 0,
    starred: false,
    popularity: 1,
    engagement: 0,
    hot: 1,
    bodyWords: BODY_WORDS,
}));

const articleBase = {
    feedId: 'f1',
    guid: 'g',
    link: 'https://example.com/story',
    published: generatedAt,
    fetchedAt: generatedAt,
    read: 0,
    starred: false,
    popularity: 1,
    engagement: 0,
    hot: 1,
};

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

function stubFetch(
    overrides: { editions?: unknown; edition?: unknown; latest?: unknown; editionsStatus?: number } = {},
) {
    globalThis.fetch = async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/editions?')) {
            if (overrides.editionsStatus !== undefined) {
                return new Response('{}', { status: overrides.editionsStatus });
            }
            if ('editions' in overrides) return json({ editions: overrides.editions });
            return json({ editions: [{ id: 'e1', status: 'ready', generatedAt, windowHours: 24 }] });
        }
        if (url.includes('/editions/latest')) {
            if (overrides.latest === null) return new Response('{}', { status: 404 });
            return json(overrides.latest ?? edition);
        }
        if (url.includes('/editions/')) {
            if ('edition' in overrides) return json(overrides.edition);
            return json(edition);
        }
        if (url.includes('/corrections')) return json({ items: [correction] });
        if (url.includes('/front-page')) return json({ generatedAt, articles: rankedArticles });
        if (url.includes('/articles/')) {
            const id = url.split('/articles/')[1]?.split('?')[0] ?? 'x';
            return json({ ...articleBase, id: decodeURIComponent(id), title: `Title ${id}` });
        }
        return json({});
    };
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + TEST_DEADLINE_MS;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error('timed out waiting for newspaper view');
}

describe('newspaper view render', function () {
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
        stubFetch();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        setActiveAccount(null);
    });

    it('renders masthead, lead story, grid, opinion, and ranked list', async () => {
        const view = document.createElement('newspaper-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot?.querySelector('.lead-headline') !== null);
            const root = view.shadowRoot!;
            expect(root.querySelector('.nameplate')?.textContent).to.equal('Times Up');
            expect(root.querySelector('.dateline')?.textContent).to.contain(formatDate(generatedAt));
            expect(root.querySelector('.dateline')?.textContent).to.contain('Last 24 hours');
            expect(root.querySelector('.model-line')?.textContent).to.contain('Model: test');
            expect(root.querySelector('.lead-headline')?.textContent).to.equal('Section 1');
            expect(root.querySelector('.lead .kicker')?.textContent).to.equal('Topic 1');
            expect(root.querySelector('.lead .deck')?.textContent).to.contain('Why section 1 matters');
            expect(root.querySelectorAll('.lead .excerpt').length).to.equal(EXPECTED_LEAD_EXCERPTS);
            expect(root.querySelectorAll('.grid-card').length).to.equal(EXPECTED_GRID_CARDS);
            expect(root.querySelector('.grid-card .card-title')?.textContent).to.equal('Section 2');
            expect(root.querySelector('.summary-card .summary-text')?.textContent).to.contain('Our editorial view');
            expect(root.querySelector('.corrections-card h3')?.textContent).to.equal('Corrections & updates');
            expect(root.querySelector('.correction-title')?.textContent).to.contain('Correction: story updated');
            expect(root.querySelector('.ranked-heading')?.textContent).to.equal('Latest ranked stories');
            expect(root.querySelectorAll('.ranked .row').length).to.equal(EXPECTED_RANKED_ROWS);
            expect(root.querySelector('.ranked .row .title')?.textContent).to.equal('Ranked story one');
            expect(root.querySelector('.ranked .row .meta')?.textContent).to.contain('example.com');
            expect(root.querySelector('.ranked .row .meta')?.textContent).to.contain(EXPECTED_READ_MINUTES);
        } finally {
            view.remove();
        }
    });

    it('dispatches open-article when an excerpt is clicked', async () => {
        const view = document.createElement('newspaper-view');
        const seen: CustomEvent[] = [];
        view.addEventListener('open-article', (event) => {
            seen.push(event as CustomEvent);
        });
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot?.querySelector('.lead .excerpt') !== null);
            const button = view.shadowRoot!.querySelector<HTMLButtonElement>('.lead .excerpt');
            button?.click();
            await waitFor(() => seen.length > 0);
            const detail = seen[0]?.detail as { article: { id: string }; index: number; items: unknown[] };
            expect(detail.article.id).to.equal('s1-a1');
            expect(detail.index).to.equal(0);
            expect(detail.items.length).to.equal(1);
        } finally {
            view.remove();
        }
    });

    it('shows the fallback text with the ranked list when no edition exists', async () => {
        stubFetch({ editions: [], latest: null });
        const view = document.createElement('newspaper-view');
        document.body.appendChild(view);
        try {
            await waitFor(
                () => view.shadowRoot?.querySelector('.empty')?.textContent?.includes('No edition yet.') ?? false,
            );
            const root = view.shadowRoot!;
            expect(root.querySelector('.empty')?.textContent).to.contain('No edition yet.');
            expect(root.querySelector('.nameplate')?.textContent).to.equal('Times Up');
            expect(root.querySelector('.dateline')).to.equal(null);
            expect(root.querySelector('.model-line')).to.equal(null);
            expect(root.querySelectorAll('.ranked .row').length).to.equal(EXPECTED_RANKED_ROWS);
        } finally {
            view.remove();
        }
    });

    it('keeps the ranked list when the editions request fails', async () => {
        stubFetch({ editionsStatus: 500, latest: null });
        const view = document.createElement('newspaper-view');
        document.body.appendChild(view);
        try {
            await waitFor(
                () => view.shadowRoot?.querySelector('.empty')?.textContent?.includes('No edition yet.') ?? false,
            );
            const root = view.shadowRoot!;
            expect(root.querySelectorAll('.ranked .row').length).to.equal(EXPECTED_RANKED_ROWS);
            expect(root.querySelector('.ranked .row .title')?.textContent).to.equal('Ranked story one');
        } finally {
            view.remove();
        }
    });

    it('renders without crashing on a malformed edition', async () => {
        stubFetch({ edition: { sections: [{ id: 1, articleIds: 'nope' }] } });
        const view = document.createElement('newspaper-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot?.querySelector('.ranked .row') !== null);
            const root = view.shadowRoot!;
            expect(root.querySelector('.nameplate')?.textContent).to.equal('Times Up');
            expect(root.querySelectorAll('.ranked .row').length).to.equal(EXPECTED_RANKED_ROWS);
        } finally {
            view.remove();
        }
    });
});

describe('partitionLead', () => {
    function section(id: string, fields: Partial<EditionSection> = {}): EditionSection {
        return { id, title: `Title ${id}`, articleIds: [], ...fields };
    }

    it('returns null lead and empty rest for no sections', () => {
        const partition = partitionLead([]);
        expect(partition.lead).to.equal(null);
        expect(partition.rest).to.deep.equal([]);
    });

    it('picks the first section with a summary or excerpts as lead', () => {
        const bare = section('a');
        const withSummary = section('b', { summary: 'Why it matters' });
        const withExcerpts = section('c', {
            excerpts: [{ articleId: 'x', title: 'T', text: 'Text' }],
        });
        const partition = partitionLead([bare, withSummary, withExcerpts]);
        expect(partition.lead).to.equal(withSummary);
        expect(partition.rest).to.deep.equal([bare, withExcerpts]);
    });

    it('prefers an excerpt-only section over a later summary', () => {
        const bare = section('a');
        const withExcerpts = section('b', {
            excerpts: [{ articleId: 'x', title: 'T', text: 'Text' }],
        });
        const partition = partitionLead([bare, withExcerpts]);
        expect(partition.lead).to.equal(withExcerpts);
        expect(partition.rest).to.deep.equal([bare]);
    });

    it('falls back to the first section when none has a body', () => {
        const first = section('a');
        const second = section('b');
        const partition = partitionLead([first, second]);
        expect(partition.lead).to.equal(first);
        expect(partition.rest).to.deep.equal([second]);
    });
});
