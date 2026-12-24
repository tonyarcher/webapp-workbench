import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import { advancedDensityAction } from '../../../src/web-components/article-list/view/article-list-advanced';
import { renderScroll } from '../../../src/web-components/article-list/render/chrome/article-list-chrome-scroll';
import type { ArticleListRenderHost } from '../../../src/web-components/article-list/render/article-list-render';
import type { ListDensity } from '../../../src/packages/core/types';

describe('article-list density', () => {
    it('persists compact and falls back to comfortable for unknown values', () => {
        const host = {
            density: 'comfortable' as ListDensity,
            saves: 0,
            saveViewSettings() {
                this.saves += 1;
            },
        };
        advancedDensityAction(host as never, new CustomEvent('density-change', { detail: 'compact' }));
        expect(host.density).to.equal('compact');
        advancedDensityAction(host as never, new CustomEvent('density-change', { detail: 'roomy' }));
        expect(host.density).to.equal('comfortable');
        expect(host.saves).to.equal(2);
    });

    it('marks the scroll container with the active density', () => {
        const host = {
            cols: 3,
            virtualizer: { getTotalSize: () => 0 },
            listView: 'detailed',
            density: 'comfortable',
            items: [],
            selectedIds: [],
            loading: false,
            mutedHidden: 0,
            priorityOnly: false,
            priorityHidden: 0,
            interestingActive: () => false,
            canUndoMute: () => false,
            view: { kind: 'all' },
            library: { error: undefined },
        };
        const scrollEl = document.createElement('div');
        renderScroll(host as unknown as ArticleListRenderHost, [], true, scrollEl);
        expect(scrollEl.dataset['density']).to.equal('comfortable');
    });
});
