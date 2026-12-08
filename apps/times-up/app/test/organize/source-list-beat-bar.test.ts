import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    renderHead,
    renderNav,
    type SourceListRenderHost,
} from '../../src/web-components/source-list/render/source-list-render';
import type { Beat } from '../../src/services/beats/beats';

const BEAT_ID = 'b1';
const BEAT_NAME = 'Hardware';

function fakeHost(): SourceListRenderHost {
    const beat: Beat = { id: BEAT_ID, name: BEAT_NAME, folderIds: [], boardIds: [] };
    const host = {
        autoHide: false,
        totalUnread: 0,
        viewsOrder: [],
        beats: [beat],
        activeBeatId: BEAT_ID,
        interestingShadow: {},
        interestingOrder: [],
        collapsed: {},
        toggleInterestingSection: () => undefined,
        library: { error: undefined },
        libraryData: { folders: [], feeds: [], savedSearches: [] },
        icon: () => document.createTextNode(''),
        pinIcon: () => document.createTextNode(''),
        filterIcon: () => document.createTextNode(''),
        menuIcon: () => document.createTextNode(''),
        folderFeeds: () => [],
        folderUnread: () => 0,
        interestingCount: () => undefined,
        isActive: () => false,
        select: () => undefined,
        onDragStart: () => undefined,
        onDragOver: () => undefined,
        onDragLeave: () => undefined,
        onDrop: async () => undefined,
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
    };
    return host as unknown as SourceListRenderHost;
}

describe('beat bar placement', () => {
    it('renders in the nav as a section, not in the sidebar head', () => {
        const host = fakeHost();
        const head = document.createElement('div');
        head.append(renderHead(host));
        expect(head.querySelector('.beat-bar')).to.equal(null);
        const nav = document.createElement('div');
        nav.append(renderNav(host, [], []));
        const bar = nav.querySelector('.beat-bar');
        expect(bar).to.not.equal(null);
        expect(bar?.querySelector('select')?.getAttribute('aria-label')).to.equal('Beat workspace');
    });
});
