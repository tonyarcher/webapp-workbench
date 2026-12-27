import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { renderScroll } from '../../src/web-components/article-list/render/chrome/article-list-chrome-scroll';
import { DEFAULT_CARD_COLS } from '../../src/web-components/article-list/view/article-list-layout';
import type { Article } from '../../src/packages/core/types';
import type { ArticleListRenderHost } from '../../src/web-components/article-list/render/article-list-render';
import { onArticleRead } from '../../src/web-components/article-list/interaction/handlers/article-list-handlers-updates';

const SAMPLE_CARD_COUNT = 7;
const REUSED_ROW_COUNT = 3;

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
        density: 'compact',
    };
    return host as unknown as ArticleListRenderHost;
}

function rowsOf(scrollEl: HTMLElement): HTMLElement[] {
    return Array.from(scrollEl.querySelectorAll<HTMLElement>('.viewport .row'));
}

describe('article-list static list render', () => {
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

    it('renders every loaded item in normal flow without positioning transforms', () => {
        const items = Array.from({ length: SAMPLE_CARD_COUNT }, (_, i) => article(`a${i}`));
        const { host, el } = mount(items);
        host.cols = DEFAULT_CARD_COLS;

        renderScroll(host, false, el);

        const rows = rowsOf(el);
        expect(rows.length).to.equal(REUSED_ROW_COUNT);
        expect(rows.every((row) => row.style.transform === '')).to.equal(true);
        const viewport = el.querySelector<HTMLElement>(':scope > .viewport');
        expect(viewport?.style.height).to.equal('');
    });

    it('reuses mounted rows on a repaint with unchanged content', () => {
        const items = [article('a1'), article('a2'), article('a3'), article('a4')];
        const { host, el } = mount(items);

        renderScroll(host, false, el);
        const [firstRow0, firstRow1] = rowsOf(el);
        const firstCard = firstRow0?.querySelector('article');

        renderScroll(host, false, el);
        const [secondRow0, secondRow1] = rowsOf(el);

        expect(secondRow0).to.equal(firstRow0);
        expect(secondRow1).to.equal(firstRow1);
        expect(secondRow0?.querySelector('article')).to.equal(firstCard);
    });

    it('rebuilds only the row whose article changed', () => {
        const items = [article('a1'), article('a2'), article('a3'), article('a4')];
        const { host, el } = mount(items);

        renderScroll(host, false, el);
        const [firstRow0, firstRow1] = rowsOf(el);

        host.items = [article('a1', { read: 1 }), items[1]!, items[2]!, items[3]!];
        renderScroll(host, false, el);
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

    it('rebuilds only the article row when its prefetched excerpt arrives', () => {
        const items = [article('a1'), article('a2'), article('a3'), article('a4')];
        const { host, el } = mount(items);

        renderScroll(host, false, el);
        const [firstRow0, firstRow1] = rowsOf(el);

        host.rowExcerpt = (id: string) => (id === 'a1' ? 'Prefetched text' : null);
        renderScroll(host, false, el);
        const [secondRow0, secondRow1] = rowsOf(el);

        expect(secondRow0).to.not.equal(firstRow0);
        expect(secondRow0?.querySelector('.row-excerpt')?.textContent).to.equal('Prefetched text');
        expect(secondRow1).to.equal(firstRow1);
    });

    it('does not reuse a row across a view switch', () => {
        const { host, el } = mount([article('a1')]);
        host.cols = 1;

        renderScroll(host, false, el);
        const [cardRow] = rowsOf(el);

        host.listView = 'detailed';
        renderScroll(host, false, el);
        const [detailedRow] = rowsOf(el);

        expect(detailedRow).to.not.equal(cardRow);
        expect(detailedRow?.className).to.not.include('cards');
    });
});
