import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { renderScroll } from '../../src/web-components/article-list/render/chrome/article-list-chrome-scroll';
import { CARD_HEIGHT, CARD_ROW_HEIGHT } from '../../src/web-components/article-list/view/article-list-virtualizer';
import type { Article } from '../../src/packages/core/types';
import type { ArticleListRenderHost } from '../../src/web-components/article-list/render/article-list-render';
import { onArticleRead } from '../../src/web-components/article-list/interaction/handlers/article-list-handlers-updates';

const VIRTUAL_TOTAL_PX = 1000;
/** .row.cards bottom padding in article-list.css. */
const CARD_ROW_BOTTOM_PADDING_PX = 16;

function article(id: string, overrides: Partial<Article> = {}): Article {
    const base: Article = {
        id,
        feedId: 'f1',
        title: `Story ${id}`,
        link: `https://example.com/${id}`,
        guid: `g-${id}`,
        summary: 'short summary',
        published: Date.now(),
        fetchedAt: Date.now(),
        read: 0,
        starred: false,
        popularity: 0,
        hot: 0,
    };
    return { ...base, ...overrides };
}

function hostWith(items: Article[]): ArticleListRenderHost {
    const host = {
        items,
        listView: 'cards',
        cols: 3,
        cursor: -1,
        selectedIds: [],
        savedArticleIds: new Set<string>(),
        rowExcerpt: () => null,
        feedTitle: () => undefined,
        feedIcon: () => undefined,
        highlightsOn: false,
        isHighlightOpen: () => false,
        highlightLoading: () => false,
        highlightResult: () => undefined,
        onToggleRowHighlight: () => {},
        onStar: async () => {},
        onSaveArticle: async () => {},
        onRowClick: () => {},
        onMarkShownRead: async () => {},
        freshnessLabel: () => '',
        loading: false,
        mutedHidden: 0,
        canUndoMute: () => false,
        library: { error: undefined },
        view: { kind: 'all' },
        virtualizer: { getTotalSize: () => VIRTUAL_TOTAL_PX },
        density: 'compact',
    };
    return host as unknown as ArticleListRenderHost;
}

function rowsOf(scrollEl: HTMLElement): HTMLElement[] {
    return Array.from(scrollEl.querySelectorAll<HTMLElement>('.viewport .row'));
}

describe('article-list scroll repaint reuse', () => {
    let scrollEl: HTMLElement | undefined;

    afterEach(() => {
        scrollEl?.remove();
        scrollEl = undefined;
    });

    function mount(items: Article[]): { host: ArticleListRenderHost; el: HTMLDivElement } {
        const el = document.createElement('div');
        document.body.append(el);
        scrollEl = el;
        return { host: hostWith(items), el };
    }

    it('estimates a card row at the measured height, not 32px higher', () => {
        // .row.cards bottom padding is 16px; the 32px CSS row-gap separates
        // grid rows inside one virtual row, and a virtual row holds one. A
        // higher estimate shifted every freshly mounted row when measured.
        expect(CARD_ROW_HEIGHT).to.equal(CARD_HEIGHT + CARD_ROW_BOTTOM_PADDING_PX);
    });

    it('reuses mounted rows on a repaint with unchanged content', () => {
        const items = [article('a1'), article('a2'), article('a3'), article('a4')];
        const { host, el } = mount(items);
        const virtualItems = [
            { index: 0, start: 0 },
            { index: 1, start: CARD_ROW_HEIGHT },
        ] as never;

        renderScroll(host, virtualItems, false, el);
        const [firstRow0, firstRow1] = rowsOf(el);
        const firstCard = firstRow0?.querySelector('article');

        renderScroll(host, virtualItems, false, el);
        const [secondRow0, secondRow1] = rowsOf(el);

        expect(secondRow0).to.equal(firstRow0);
        expect(secondRow1).to.equal(firstRow1);
        expect(secondRow0?.querySelector('article')).to.equal(firstCard);
    });

    it('rebuilds only the row whose article changed', () => {
        const items = [article('a1'), article('a2'), article('a3'), article('a4')];
        const { host, el } = mount(items);
        const virtualItems = [
            { index: 0, start: 0 },
            { index: 1, start: CARD_ROW_HEIGHT },
        ] as never;

        renderScroll(host, virtualItems, false, el);
        const [firstRow0, firstRow1] = rowsOf(el);

        host.items = [article('a1', { read: 1 }), items[1]!, items[2]!, items[3]!];
        renderScroll(host, virtualItems, false, el);
        const [secondRow0, secondRow1] = rowsOf(el);

        expect(secondRow0).to.not.equal(firstRow0);
        expect(secondRow1).to.equal(firstRow1);
    });

    it('patches a batched article-read once, duplicates included', () => {
        const items = [
            article('a'),
            article('b', {
                duplicates: [article('b1'), article('b2')],
            }),
            article('c'),
        ];
        let updates = 0;
        const host = {
            items,
            requestUpdate: () => {
                updates++;
            },
        };
        const readEvent = (ids: string[]): Event => ({ detail: { ids, read: 1 } }) as unknown as Event;

        onArticleRead(host as never, readEvent(['a', 'b1', 'b2']));

        expect(updates).to.equal(1);
        expect(host.items[0]?.read).to.equal(1);
        expect(host.items[1]?.duplicates?.map((d) => d.read)).to.deep.equal([1, 1]);
        expect(host.items[2]?.read).to.equal(0);

        const before = host.items;
        onArticleRead(host as never, readEvent(['a', 'b1', 'b2']));
        expect(updates).to.equal(1);
        expect(host.items).to.equal(before);
    });

    it('does not reuse a row across a view switch', () => {
        const items = [article('a1')];
        const { host, el } = mount(items);
        host.cols = 1;

        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [cardRow] = rowsOf(el);

        host.listView = 'detailed';
        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [detailedRow] = rowsOf(el);

        expect(detailedRow).to.not.equal(cardRow);
        expect(detailedRow?.className).to.not.include('cards');
    });

    it('patches a newly arrived excerpt without rebuilding the row', () => {
        const { host, el } = mount([article('a1')]);
        host.cols = 1;

        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [firstRow] = rowsOf(el);
        expect(firstRow?.querySelector('.row-excerpt')).to.equal(null);

        host.rowExcerpt = (id: string) => (id === 'a1' ? 'Fresh excerpt text' : null);
        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [secondRow] = rowsOf(el);

        expect(secondRow).to.equal(firstRow);
        expect(secondRow?.querySelector('.row-excerpt')?.textContent).to.equal('Fresh excerpt text');
    });

    it('inserts an arrived excerpt after the summary in a detailed row', () => {
        const { host, el } = mount([article('a1')]);
        host.listView = 'detailed';

        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [firstRow] = rowsOf(el);
        expect(firstRow?.querySelector('.row-excerpt')).to.equal(null);

        host.rowExcerpt = (id: string) => (id === 'a1' ? 'Detailed excerpt' : null);
        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [secondRow] = rowsOf(el);
        const excerpt = secondRow?.querySelector('.row-excerpt');

        expect(secondRow).to.equal(firstRow);
        expect(excerpt?.textContent).to.equal('Detailed excerpt');
        expect(excerpt?.previousElementSibling?.classList.contains('summary')).to.equal(true);

        host.rowExcerpt = (id: string) => (id === 'a1' ? 'Updated excerpt' : null);
        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        expect(rowsOf(el)[0]?.querySelector('.row-excerpt')).to.equal(excerpt);
        expect(excerpt?.textContent).to.equal('Updated excerpt');
    });

    it('inserts an arrived excerpt after the title row in a headline row', () => {
        const { host, el } = mount([article('a1')]);
        host.listView = 'headline';

        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [firstRow] = rowsOf(el);
        expect(firstRow?.querySelector('.row-excerpt')).to.equal(null);

        host.rowExcerpt = (id: string) => (id === 'a1' ? 'Headline excerpt' : null);
        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [secondRow] = rowsOf(el);
        const excerpt = secondRow?.querySelector('.row-excerpt');

        expect(secondRow).to.equal(firstRow);
        expect(excerpt?.textContent).to.equal('Headline excerpt');
        expect(excerpt?.previousElementSibling?.classList.contains('row-top')).to.equal(true);
    });

    it('moves a reused row to its new virtual start', () => {
        const items = [article('a1')];
        const { host, el } = mount(items);

        renderScroll(host, [{ index: 0, start: 0 }] as never, false, el);
        const [firstRow] = rowsOf(el);

        renderScroll(host, [{ index: 0, start: 123 }] as never, false, el);
        const [secondRow] = rowsOf(el);

        expect(secondRow).to.equal(firstRow);
        expect(secondRow?.style.transform).to.equal('translateY(123px)');
    });
});
