// The sidebar's reading order, in a real DOM. All and Today pin above
// Interesting, then the feed tree, then the remaining views. Settings lives
// in the account menu, not the sidebar.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import type { Feed, Folder } from '../../src/packages/core/types';
import { renderNav, type SourceListRenderHost } from '../../src/web-components/source-list/render/source-list-render';

const folder: Folder = { id: 'f1', title: 'Tech', createdAt: 1 };
const feed: Feed = {
    id: 'fd1',
    title: 'Ars Technica',
    url: 'https://example.test/rss',
    folderIds: ['f1'],
    unread: 3,
    addedAt: 1,
};

/** Only the surface renderNav reads; the rest of the host is not exercised here. */
function host(overrides: Record<string, unknown> = {}): SourceListRenderHost {
    return {
        library: { error: undefined },
        libraryData: { folders: [folder], savedSearches: [] },
        interestingShadow: {},
        interestingOrder: [],
        collapsed: {},
        totalUnread: 0,
        interestingCount: () => 0,
        isActive: () => false,
        select: () => {},
        onDragStart: () => {},
        folderUnread: () => 0,
        folderFeeds: () => [],
        toggleFolder: () => {},
        beats: [],
        activeBeatId: null,
        onBeatSelect: () => {},
        onBeatCreate: () => {},
        onBeatRename: () => {},
        onBeatDelete: () => {},
        onBeatTodayPerFolder: () => {},
        onBeatStrictness: () => {},
        icon: () => document.createElement('span'),
        menuIcon: () => document.createElement('span'),
        ...overrides,
    } as unknown as SourceListRenderHost;
}

function render(hostArg: SourceListRenderHost): HTMLElement {
    const root = document.createElement('div');
    root.append(renderNav(hostArg, [folder], []));
    document.body.append(root);
    return root;
}

function rowLabels(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll('.item .label')).map((node) => node.textContent ?? '');
}

describe('source-list nav order', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('renders every view above Interesting and the feed tree', () => {
        const root = render(
            host({
                interestingShadow: { f1: true },
                folderFeeds: () => [feed],
            }),
        );
        const text = root.textContent ?? '';
        const at = (needle: string) => text.indexOf(needle);
        expect(at('All')).to.be.greaterThan(-1);
        expect(at('All')).to.be.lessThan(at('Today'));
        expect(at('Today')).to.be.lessThan(at('Interesting'));
        expect(at('Front Page')).to.be.lessThan(at('Interesting'));
        expect(at('Interesting')).to.be.lessThan(at('Tech'));
        expect(at('Ars Technica')).to.be.greaterThan(at('Interesting'));
        expect(rowLabels(root)).not.to.include('Settings');
    });
});
