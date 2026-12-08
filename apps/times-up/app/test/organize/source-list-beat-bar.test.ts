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

let toggles = 0;
function fakeHost(): SourceListRenderHost {
    toggles = 0;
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
        toggleBeatsSection: () => {
            toggles += 1;
        },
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

describe('beat box placement', () => {
    it('renders as a small collapsed container in the nav with a left toggle button', () => {
        const host = fakeHost();
        const head = document.createElement('div');
        head.append(renderHead(host));
        expect(head.querySelector('.beat-box')).to.equal(null);
        const nav = document.createElement('div');
        nav.append(renderNav(host, [], []));
        const box = nav.querySelector('.beat-box');
        expect(box).to.not.equal(null);
        const toggle = box?.querySelector('button.beat-toggle');
        expect(toggle).to.not.equal(null);
        expect(toggle?.getAttribute('aria-expanded')).to.equal('false');
        expect(toggle?.textContent).to.contain('Beats');
        expect(box?.querySelector('select')).to.equal(null);
        toggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(toggles).to.equal(1);
    });

    it('shows the beat controls inside the box when expanded', () => {
        const host = fakeHost();
        (host as unknown as { collapsed: Record<string, boolean> }).collapsed = { __beats__: true };
        const nav = document.createElement('div');
        nav.append(renderNav(host, [], []));
        const box = nav.querySelector('.beat-box');
        expect(box?.querySelector('button.beat-toggle')?.getAttribute('aria-expanded')).to.equal('true');
        expect(box?.querySelector('select')?.getAttribute('aria-label')).to.equal('Beat workspace');
        expect(box?.textContent).to.contain('New');
    });
});
