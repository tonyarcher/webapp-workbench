import '../test-setup';
import { expect } from '@esm-bundle/chai';
import type { Feed, Folder, SavedSearch } from '../../src/packages/core/types';
import {
    feedRowKey,
    folderRowKey,
    interestingFolderRowKey,
    savedSearchRowKey,
    sidebarRowOptions,
    type SidebarRowOptionsHost,
} from '../../src/web-components/source-list/render/source-list-row-options';

const folder: Folder = { id: 'f1', title: 'Tech', createdAt: 1 };
const feed: Feed = {
    id: 'fd1',
    title: 'Ars Technica',
    url: 'https://example.test/rss',
    folderIds: ['f1'],
    unread: 3,
    addedAt: 1,
};
const search: SavedSearch = {
    id: 's1',
    title: 'Rust',
    query: 'rust',
    scopeKind: 'all',
    createdAt: 1,
    unread: 0,
};

function host(overrides: Partial<SidebarRowOptionsHost> = {}): SidebarRowOptionsHost {
    return {
        sidebarSections: {},
        viewsOrder: ['all', 'today', 'interesting'],
        libraryData: { folders: [folder], feeds: [feed], savedSearches: [search] },
        interestingShadow: { f1: true },
        interestingOrder: ['f1'],
        ...overrides,
    };
}

describe('sidebar row options', () => {
    it('lists views, sections, folders, feeds, saved searches, and Interesting folders', () => {
        const rows = sidebarRowOptions(host());
        const labels = rows.map((row) => row.label);
        expect(labels).to.include('All');
        expect(labels).to.include('Today');
        expect(labels).not.to.include('Interesting in Top');
        expect(labels).to.include('Interesting');
        expect(labels).to.include('Folders');
        expect(labels).to.include('Tech');
        expect(labels).to.include('Ars Technica');
        expect(labels).to.include('Rust');
        expect(labels).to.include('Interesting in Tech');
        expect(rows.find((row) => row.key === 'all')?.group).to.equal('Views');
        expect(rows.find((row) => row.key === folderRowKey('f1'))?.group).to.equal('Folders');
    });

    it('reflects hidden rows from the synced map', () => {
        const rows = sidebarRowOptions(
            host({
                sidebarSections: {
                    today: false,
                    [feedRowKey('fd1')]: false,
                    [savedSearchRowKey('s1')]: false,
                    [interestingFolderRowKey('f1')]: false,
                },
            }),
        );
        expect(rows.find((row) => row.key === 'today')?.visible).to.equal(false);
        expect(rows.find((row) => row.key === 'all')?.visible).to.equal(true);
        expect(rows.find((row) => row.key === feedRowKey('fd1'))?.visible).to.equal(false);
        expect(rows.find((row) => row.key === savedSearchRowKey('s1'))?.visible).to.equal(false);
        expect(rows.find((row) => row.key === interestingFolderRowKey('f1'))?.visible).to.equal(false);
        expect(rows.find((row) => row.key === folderRowKey('f1'))?.visible).to.equal(true);
    });
});
