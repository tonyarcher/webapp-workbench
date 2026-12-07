import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    cardRowTemplate,
    detailRowTemplate,
    headlineRowTemplate,
} from '../../src/web-components/article-list/render/article-list-render';
import type { Article } from '../../src/packages/core/types';

const ONE_HOUR_MS = 3_600_000;
const CONTENT_REPEAT_COUNT = 1200;
const SUMMARY_REPEAT_COUNT = 200;

const article: Article = {
    id: 'a1',
    feedId: 'f1',
    title: 'Long read',
    link: 'https://example.com/a1',
    guid: 'g1',
    author: 'A',
    summary: 'summary '.repeat(SUMMARY_REPEAT_COUNT),
    content: '<p>' + 'content '.repeat(CONTENT_REPEAT_COUNT) + '</p>',
    published: Date.now() - ONE_HOUR_MS,
    fetchedAt: Date.now(),
    read: 0,
    starred: false,
    popularity: 0,
    hot: 0,
    scores: { worthy: 0.9, interest: 0.8, popularityOutlook: 0.2, readability: 0.5 },
    clusterLabel: 'AI chips',
    clusterGrowth: 2.4,
    affinity: 2,
};

function mount(node: Node): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    host.appendChild(node);
    return host;
}

describe('article-list heads-up line (VIEW4)', () => {
    let host: HTMLElement | undefined;
    let originalFetch: typeof fetch;

    beforeEach(() => {
        originalFetch = globalThis.fetch;
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
            if (url.includes('/body')) throw new Error(`unexpected body request: ${url}`);
            return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        host?.remove();
        host = undefined;
    });

    it('renders heads-up metadata in card rows without requesting body', () => {
        host = mount(
            cardRowTemplate(
                article,
                false,
                undefined,
                undefined,
                false,
                false,
                () => {},
                () => {},
                null,
                false,
                undefined,
            ),
        );
        const line = host.querySelector<HTMLElement>('[data-testid="heads-up-line"]');
        expect(line).to.exist;
        expect(line!.textContent).to.contain('Unread');
        expect(line!.textContent).to.contain('High worthy + interest');
        expect(line!.textContent).to.contain('Growing: AI chips');
        expect(line!.textContent).to.contain('Affinity match');
        const title = host.querySelector('.grid-card-title');
        expect(title).to.exist;
        expect(line!.compareDocumentPosition(title!) & Node.DOCUMENT_POSITION_FOLLOWING).to.not.equal(0);
    });

    it('renders heads-up line in detail rows', () => {
        host = mount(
            detailRowTemplate(
                article,
                false,
                undefined,
                undefined,
                () => {},
                () => {},
                undefined,
                null,
            ),
        );
        const line = host.querySelector<HTMLElement>('[data-testid="heads-up-line"]');
        expect(line).to.exist;
        expect(line!.getAttribute('class')).to.equal('heads-up');
        expect(line!.textContent).to.contain('Unread');
    });

    it('renders heads-up line in headline rows inside the virtualized row', () => {
        const row = document.createElement('div');
        row.className = 'row headline';
        row.appendChild(
            headlineRowTemplate(
                article,
                false,
                undefined,
                () => {},
                () => {},
                undefined,
            ),
        );
        host = mount(row);
        const line = host.querySelector<HTMLElement>('.row.headline > [data-testid="heads-up-line"]');
        expect(line).to.exist;
        expect(line!.textContent).to.contain('High worthy + interest');
        const top = host.querySelector<HTMLElement>('.row.headline > .row-top');
        expect(top).to.exist;
        expect(line!.compareDocumentPosition(top!) & Node.DOCUMENT_POSITION_FOLLOWING).to.not.equal(0);
    });

    it('has basic accessibility semantics', () => {
        host = mount(
            cardRowTemplate(
                article,
                false,
                undefined,
                undefined,
                false,
                false,
                () => {},
                () => {},
                null,
                false,
                undefined,
            ),
        );
        const line = host.querySelector<HTMLElement>('[data-testid="heads-up-line"]');
        expect(line).to.exist;
        expect(line!.tagName.toLowerCase()).to.equal('p');
        expect(line!.textContent!.trim().length).to.be.greaterThan(0);
        expect(line!.getAttribute('aria-hidden')).to.equal(null);
    });
});
