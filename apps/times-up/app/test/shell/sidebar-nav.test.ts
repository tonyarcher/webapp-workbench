// The sidebar's reading order, in a real DOM. All and Today pin above
// Interesting, then the feed tree, then the remaining views. Settings lives
// in the account menu, not the sidebar.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import type { Feed, Folder, SavedSearch } from '../../src/packages/core/types';
import {
    feedRowKey,
    folderRowKey,
    interestingFolderRowKey,
    savedSearchRowKey,
} from '../../src/web-components/source-list/render/source-list-row-options';
import { renderNav, type SourceListRenderHost } from '../../src/web-components/source-list/render/source-list-render';

const folder: Folder = { id: 'f1', title: 'Tech', createdAt: 1 };
const search: SavedSearch = {
    id: 's1',
    title: 'Saved search',
    query: 'rust',
    scopeKind: 'all',
    createdAt: 1,
    unread: 0,
};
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
        collapsed: { f1: false },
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

    it('hides rows marked hidden in the sidebar options', () => {
        const root = render(
            host({
                interestingShadow: { f1: true },
                folderFeeds: () => [feed],
                libraryData: { folders: [folder], feeds: [feed], savedSearches: [search] },
                sidebarSections: { today: false, 'saved-searches': false },
            }),
        );
        expect(rowLabels(root)).not.to.include('Today');
        expect(rowLabels(root)).to.include('All');
        expect(rowLabels(root)).not.to.include('Saved search');
    });

    it('hides an individually disabled folder, feed, saved search, and Interesting folder', () => {
        const root = render(
            host({
                interestingShadow: { f1: true },
                folderFeeds: () => [feed],
                libraryData: { folders: [folder], feeds: [feed], savedSearches: [search] },
                sidebarSections: {
                    [folderRowKey('f1')]: false,
                    [feedRowKey('fd1')]: false,
                    [savedSearchRowKey('s1')]: false,
                    [interestingFolderRowKey('f1')]: false,
                },
            }),
        );
        expect(rowLabels(root)).not.to.include('Tech');
        expect(rowLabels(root)).not.to.include('Ars Technica');
        expect(rowLabels(root)).not.to.include('Saved search');
        expect(rowLabels(root)).not.to.include('Interesting in Tech');
        expect(root.querySelector('.section-label')).not.to.equal(null);
    });

    it('folds folders up by default until expanded', () => {
        const root = render(
            host({
                collapsed: {},
                folderFeeds: () => [feed],
            }),
        );
        expect(rowLabels(root)).to.include('Tech');
        expect(rowLabels(root)).not.to.include('Ars Technica');
    });

    it('hides a feed row while keeping its folder row', () => {
        const root = render(
            host({
                folderFeeds: () => [feed],
                sidebarSections: { [feedRowKey('fd1')]: false },
            }),
        );
        expect(rowLabels(root)).to.include('Tech');
        expect(rowLabels(root)).not.to.include('Ars Technica');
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
