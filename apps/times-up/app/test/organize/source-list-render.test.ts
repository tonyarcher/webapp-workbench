import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { renderNav, type SourceListRenderHost } from '../../src/web-components/source-list/render/source-list-render';
import type { Feed, Folder } from '../../src/packages/core/types';

const FOLDER_ID = 'folder-1';
const FOLDER_TITLE = 'Tech';

function fakeHost(): SourceListRenderHost {
    const folder: Folder = { id: FOLDER_ID, title: FOLDER_TITLE, createdAt: 1 };
    const feed: Feed = {
        id: 'feed-1',
        url: 'https://example.com/feed.xml',
        siteUrl: 'https://example.com',
        title: 'Example',
        unread: 0,
        folderIds: [FOLDER_ID],
        addedAt: 1,
    };
    return {
        autoHide: false,
        totalUnread: 0,
        viewsOrder: [],
        beats: [],
        activeBeatId: null,
        interestingShadow: {},
        interestingOrder: [],
        interestingUnreadOnly: true,
        collapsed: { [FOLDER_ID]: false },
        sidebarSections: {},
        hideReadByFolder: {},
        toggleInterestingSection: () => undefined,
        toggleBeatsSection: () => undefined,
        library: { error: undefined },
        libraryData: { folders: [folder], feeds: [feed], savedSearches: [] },
        icon: () => document.createTextNode(''),
        pinIcon: () => document.createTextNode(''),
        filterIcon: () => document.createTextNode(''),
        menuIcon: () => document.createTextNode(''),
        folderFeeds: () => [feed],
        folderUnread: () => 0,
        interestingCount: () => undefined,
        isActive: () => false,
        select: () => undefined,
        onDragStart: () => undefined,
        onDragOver: () => undefined,
        onDragLeave: () => undefined,
        onDrop: async () => undefined,
        onDragEnd: () => undefined,
        onResizeStart: () => undefined,
        onResizeMove: () => undefined,
        onResizeEnd: () => undefined,
        onResizeKey: () => undefined,
        sidebarWidth: 280,
        onRetryLibrary: () => undefined,
        onAddFeed: () => undefined,
        toggleFolder: () => undefined,
        onBeatSelect: () => undefined,
        onBeatCreate: () => undefined,
        onBeatRename: () => undefined,
        onBeatDelete: () => undefined,
        onBeatTodayPerFolder: () => undefined,
        onBeatStrictness: () => undefined,
    } as unknown as SourceListRenderHost;
}

describe('source list folder rows', () => {
    it('renders folder rows without a leading folder icon', () => {
        const host = fakeHost();
        const nav = document.createElement('nav');
        nav.append(renderNav(host, host.libraryData.folders, []));

        const folderRow = nav.querySelector(`[data-folder-id="${FOLDER_ID}"]`);
        expect(folderRow).not.to.equal(null);

        const openButton = folderRow?.querySelector('.item-open');
        expect(openButton).not.to.equal(null);
        expect(openButton?.querySelector('.icon')).to.equal(null);
        expect(openButton?.querySelector('.label')?.textContent).to.equal(FOLDER_TITLE);
    });
});
