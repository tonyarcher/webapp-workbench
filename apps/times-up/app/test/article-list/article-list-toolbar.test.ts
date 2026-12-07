import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { renderToolbar } from '../../src/web-components/article-list/render/article-list-render-chrome';
import type { ArticleListRenderHost } from '../../src/web-components/article-list/render/article-list-render';

const CATCH_UP_BUDGET = 30;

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

    it('groups the minutes select directly with the Catch me up button', () => {
        const { rendered } = fixture();
        const group = rendered.querySelector('.catch-up-group');
        expect(group, 'catch-up group').to.not.equal(null);
        const select = group?.querySelector('select');
        expect(select?.getAttribute('aria-label')).to.equal('Catch-up minutes');
        expect(select?.value).to.equal('10');
        const button = group?.querySelector('button');
        expect(button?.textContent).to.equal('Catch me up');
        expect(group?.children[0]?.querySelector('select')).to.equal(select);
    });

    it('updates the host budget when the grouped select changes', () => {
        const { host, rendered } = fixture();
        const select = rendered.querySelector('.catch-up-group select') as HTMLSelectElement;
        select.value = '30';
        select.dispatchEvent(new Event('change'));
        expect(host.catchUpBudget).to.equal(CATCH_UP_BUDGET);
    });

    it('keeps page size out of the toolbar', () => {
        const { rendered } = fixture();
        expect(rendered.querySelector('[aria-label="Articles shown at a time"]')).to.equal(null);
    });
});
