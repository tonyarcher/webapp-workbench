// The sidebar's reading order, in a real DOM. All and Today pin above
// Interesting, then the feed tree, then the remaining views. Settings lives
// in the account menu, not the sidebar.
import './test-setup';
import { expect } from '@esm-bundle/chai';
import type { Feed, Folder } from '../src/types';
import { renderNav, type SourceListRenderHost } from '../src/web-components/source-list/source-list-render';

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

    it('pins All and Today above Interesting and the feed tree', () => {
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
        expect(at('Interesting')).to.be.lessThan(at('Tech'));
        expect(at('Ars Technica')).to.be.lessThan(at('Front Page'));
        expect(rowLabels(root)).not.to.include('Settings');
    });

    it('makes the pinned views draggable so All can swap with Today', () => {
        const root = render(host({ interestingShadow: { f1: true } }));
        const all = root.querySelector<HTMLElement>('[data-view-id="all"]');
        const today = root.querySelector<HTMLElement>('[data-view-id="today"]');
        expect(all?.draggable).to.equal(true);
        expect(today?.draggable).to.equal(true);
        const labels = rowLabels(root);
        expect(labels.indexOf('All')).to.be.lessThan(labels.indexOf('Today'));
    });

    it('keeps the settings panels out of the sidebar', () => {
        const root = render(
            host({
                interestingShadow: { f1: true },
                folderFeeds: () => [feed],
            }),
        );
        const text = root.textContent ?? '';
        for (const gone of ['Stats', 'Privacy', 'Glossary', 'Organize', 'Mute filters']) {
            expect(text).not.to.include(gone);
        }
    });

    it('marks stale and unreachable feeds with distinct, labelled indicators', () => {
        const stale = { ...feed, status: 'stale' as const, lastFetchedAt: 1 };
        const dead = {
            ...feed,
            id: 'fd2',
            title: 'Feed Two',
            status: 'unreachable' as const,
            consecutiveFailures: 3,
            lastError: 'timeout',
        };
        const root = render(host({ folderFeeds: () => [stale, dead] }));
        const marks = root.querySelectorAll<HTMLElement>('.feed-error');
        expect(marks.length).to.equal(2);
        expect(marks[0]!.getAttribute('aria-label')).to.equal('Feed stale');
        expect(marks[1]!.getAttribute('aria-label')).to.equal('Feed unreachable');
        expect(marks[1]!.title).to.include('timeout');
        expect(marks[1]!.title).to.include('Refresh from Feed options');
    });

    it('always shows the Interesting header, even with no folders enabled', () => {
        const root = render(host({ folderFeeds: () => [feed] }));
        const text = root.textContent ?? '';
        expect(text).to.include('Interesting');
        expect(text).to.include('Include folders (0 of 1)');
        expect(text).not.to.include('Interesting in Tech');
        const toggle = root.querySelector<HTMLButtonElement>('.interesting-settings .chev-btn')!;
        expect(toggle.getAttribute('aria-expanded')).to.equal('false');
        expect(toggle.getAttribute('aria-label')).to.equal('Show include folders');
        expect(toggle.querySelector('.chev')).to.not.equal(null);
    });

    it('expands the include list and toggles folders through the host', () => {
        const stub = host({
            folderFeeds: () => [feed],
            interestingShadow: { f1: true },
            collapsed: { __interesting_settings__: true },
        });
        const root = render(stub);
        const boxes = root.querySelectorAll<HTMLInputElement>('.interesting-include input[type="checkbox"]');
        expect(boxes.length).to.equal(1);
        expect(boxes[0]!.checked).to.equal(true);
        expect(boxes[0]!.getAttribute('aria-label')).to.equal('Include Tech in Interesting');
        boxes[0]!.click();
        expect(stub.interestingShadow).to.deep.equal({});
    });

    it('honours the persisted Interesting collapse', () => {
        const root = render(
            host({
                interestingShadow: { f1: true },
                collapsed: { __interesting__: true },
                folderFeeds: () => [feed],
            }),
        );
        const toggle = root.querySelector<HTMLButtonElement>('.section-row .chev-btn')!;
        expect(toggle.getAttribute('aria-expanded')).to.equal('false');
        expect(toggle.getAttribute('aria-label')).to.equal('Expand Interesting section');
        expect(root.textContent).not.to.include('Interesting in Tech');
    });
});
