import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { renderToolbar } from '../../src/web-components/article-list/render/article-list-render-chrome';
import type { ArticleListRenderHost } from '../../src/web-components/article-list/render/article-list-render';

describe('article-list toolbar catch-up group', () => {
    let toolbar: HTMLElement | undefined;

    afterEach(() => {
        toolbar?.remove();
        toolbar = undefined;
    });

    function fixture(budget = 10) {
        const host = {
            view: { kind: 'all' },
            viewTitle: () => 'All',
            freshnessLabel: () => '',
            sort: 'hot',
            listView: 'detailed',
            maxCardCols: 4,
            pageSize: 50,
            catchUpBudget: budget,
            refreshing: false,
            priorityOnly: false,
            searchScope: 'all',
            saveViewSettings: () => {},
            updateCols: () => {},
            onMarkShownRead: async () => {},
            onToggleAdvanced: () => {},
            onRefresh: async () => {},
            onSearchQuery: () => {},
            onSearchScope: () => {},
        };
        const rendered = renderToolbar(host as unknown as ArticleListRenderHost);
        document.body.append(rendered);
        toolbar = rendered;
        return { host, rendered };
    }

    it('keeps catch-up controls out of the toolbar', () => {
        const { rendered } = fixture();
        expect(rendered.querySelector('.catch-up-group')).to.equal(null);
        expect(rendered.querySelector('[aria-label="Catch-up minutes"]')).to.equal(null);
    });

    it('renders refresh as an icon with an accessible name', () => {
        const { rendered } = fixture();
        const refresh = rendered.querySelector('.refresh') as HTMLButtonElement;
        expect(refresh.textContent).to.equal('↻');
        expect(refresh.getAttribute('aria-label')).to.equal('Refresh');
    });

    it('keeps page size out of the toolbar', () => {
        const { rendered } = fixture();
        expect(rendered.querySelector('[aria-label="Articles shown at a time"]')).to.equal(null);
    });
});
