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
        let resets = 0;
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
            reset: async () => {
                resets += 1;
            },
        };
        const rendered = renderToolbar(host as unknown as ArticleListRenderHost);
        document.body.append(rendered);
        toolbar = rendered;
        return { host, rendered, resets: () => resets };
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

    it('puts page size in the toolbar and reloads live on change', () => {
        const { rendered, resets } = fixture();
        const select = rendered.querySelector('[aria-label="Articles at a time"]') as HTMLSelectElement;
        expect(select).not.to.equal(null);
        expect(select.value).to.equal('50');
        select.value = '100';
        select.dispatchEvent(new Event('change'));
        expect(resets()).to.equal(1);
    });
});
