import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    renderInterestingSection,
    type InterestingSectionHost,
} from '../../src/web-components/source-list/feeds/source-list-interesting-section';
import type { Folder } from '../../src/packages/core/types';
import { interestingFolderRowKey } from '../../src/web-components/source-list/render/source-list-row-options';

const folder: Folder = { id: 'f1', title: 'Tech', createdAt: 1 };
const POSITIVE_BADGE = 3;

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
