import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    renderInterestingSection,
    type InterestingSectionHost,
} from '../../src/web-components/source-list/feeds/source-list-interesting-section';
import type { Folder } from '../../src/packages/core/types';
import { interestingFolderRowKey } from '../../src/web-components/source-list/render/source-list-row-options';
import {
    BEST_OF_INTERESTING_ID,
    BEST_OF_INTERESTING_TITLE,
} from '../../src/web-components/article-list/view/article-list-view-scope';

const folder: Folder = { id: 'f1', title: 'Tech', createdAt: 1 };
const POSITIVE_BADGE = 3;
const SECOND_COUNT = 5;
const TOTAL_BADGE = POSITIVE_BADGE + SECOND_COUNT;

function host(count: number | undefined, collapsed = false, interestingUnreadOnly = false): InterestingSectionHost {
    return {
        interestingShadow: { f1: true },
        interestingOrder: ['f1'],
        interestingUnreadOnly,
        collapsed: collapsed ? { __interesting__: true } : {},
        toggleInterestingSection: () => {},
        onOpenMenu: () => {},
        menuIcon: () => document.createElement('span'),
        interestingCount: () => count,
        isActive: () => false,
        select: () => {},
        onDragStart: () => {},
    };
}

function mount(h: InterestingSectionHost): HTMLElement {
    const root = document.createElement('div');
    root.append(renderInterestingSection(h, [folder]));
    return root;
}

describe('Interesting sidebar section', () => {
    it('puts a Best of Interesting aggregate at the top with the total unread badge', () => {
        let selected: string | undefined;
        const second: Folder = { id: 'f2', title: 'Sport', createdAt: 2 };
        const root = document.createElement('div');
        root.append(
            renderInterestingSection(
                {
                    ...host(2),
                    interestingShadow: { f1: true, f2: true },
                    interestingOrder: ['f1', 'f2'],
                    interestingCount: (id) => (id === 'f1' ? POSITIVE_BADGE : SECOND_COUNT),
                    select: (view) => {
                        if (view.kind === 'interesting') selected = view.id;
                    },
                },
                [folder, second],
            ),
        );
        const rows = root.querySelectorAll('.item[data-interesting-id]');
        expect(rows[0]?.getAttribute('data-interesting-id')).to.equal(BEST_OF_INTERESTING_ID);
        expect(rows[0]?.querySelector('.label')?.textContent).to.equal(BEST_OF_INTERESTING_TITLE);
        expect(rows[0]?.querySelector('.badge')?.textContent).to.equal(String(TOTAL_BADGE));
        rows[0]?.querySelector('button.item-open')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(selected).to.equal(BEST_OF_INTERESTING_ID);
    });

    it('keeps a zero-count folder row greyed out and shows the zero badge when empty rows are shown', () => {
        const root = mount(host(0));
        const row = root.querySelector('.item[data-interesting-id="f1"]');
        expect(row).not.to.equal(null);
        expect(row?.classList.contains('empty')).to.equal(true);
        expect(row?.querySelector('.badge')?.textContent).to.equal('0');
    });

    it('hides a zero-count folder row when the section shows unread only', () => {
        const root = mount(host(0, false, true));
        expect(root.querySelector('.item[data-interesting-id="f1"]')).to.equal(null);
    });

    it('keeps folders with unread when the section shows unread only', () => {
        const root = mount(host(POSITIVE_BADGE, false, true));
        expect(root.querySelector('.item[data-interesting-id="f1"] .badge')?.textContent).to.equal('3');
    });

    it('shows a positive badge', () => {
        expect(mount(host(POSITIVE_BADGE)).querySelector('.badge')?.textContent).to.equal('3');
    });

    it('omits the badge when no count is known yet', () => {
        expect(mount(host(undefined)).querySelector('.badge')).to.equal(null);
    });

    it('hides a folder row turned off in the sidebar row options', () => {
        const root = mount({
            ...host(2),
            sidebarSections: { [interestingFolderRowKey('f1')]: false },
        });
        expect(root.querySelector('.section-label')?.textContent).to.equal('Interesting');
        expect(root.querySelector('.item[data-interesting-id="f1"]')).to.equal(null);
    });

    it('keeps the header and hides only the rows when collapsed', () => {
        const root = mount(host(2, true));
        expect(root.querySelector('.section-label')?.textContent).to.equal('Interesting');
        expect(root.querySelector('.item[data-interesting-id="f1"]')).to.equal(null);
    });
});
