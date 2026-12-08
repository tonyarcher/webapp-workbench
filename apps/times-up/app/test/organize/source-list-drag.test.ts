import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    autoScrollStep,
    dropFolderId,
    handleDragOver,
    handleEndDrag,
    reorderFolderIds,
    resolveDropTarget,
} from '../../src/web-components/source-list/interaction/source-list-drag';

const NAV_TOP = 0;
const NAV_BOTTOM = 600;
const MIDDLE_Y = 300;
const TOP_EDGE_Y = 40;
const ABOVE_NAV_Y = -100;
const BOTTOM_EDGE_Y = 560;
const BELOW_NAV_Y = 700;
const MAX_STEP = 18;

describe('sidebar drag auto-scroll', () => {
    it('does nothing in the middle of the list', () => {
        expect(autoScrollStep(MIDDLE_Y, NAV_TOP, NAV_BOTTOM)).to.equal(0);
    });

    it('scrolls up near the top edge and down near the bottom edge', () => {
        expect(autoScrollStep(TOP_EDGE_Y, NAV_TOP, NAV_BOTTOM)).to.be.lessThan(0);
        expect(autoScrollStep(BOTTOM_EDGE_Y, NAV_TOP, NAV_BOTTOM)).to.be.greaterThan(0);
    });

    it('ramps speed as the pointer goes deeper into an edge', () => {
        const shallow = Math.abs(autoScrollStep(TOP_EDGE_Y, NAV_TOP, NAV_BOTTOM));
        const deep = Math.abs(autoScrollStep(ABOVE_NAV_Y, NAV_TOP, NAV_BOTTOM));
        expect(deep).to.be.greaterThan(shallow);
    });

    it('caps the step once the pointer leaves the list', () => {
        expect(autoScrollStep(ABOVE_NAV_Y, NAV_TOP, NAV_BOTTOM)).to.equal(-MAX_STEP);
        expect(autoScrollStep(BELOW_NAV_Y, NAV_TOP, NAV_BOTTOM)).to.equal(MAX_STEP);
    });
});

const DRAGGED_FOLDER = 'dragged-folder';
const INTERESTING_FOLDER = 'interesting-folder';

function interestingRow(folderId: string): HTMLElement {
    const row = document.createElement('div');
    row.setAttribute('data-interesting-id', folderId);
    return row;
}

describe('drop over Interesting rows', () => {
    it("resolves a folder drop over an Interesting row to that row's folder", () => {
        const row = interestingRow(INTERESTING_FOLDER);
        expect(dropFolderId('folder', row, [])).to.equal(INTERESTING_FOLDER);
    });

    it("resolves a feed drop over an Interesting row to that row's folder", () => {
        const row = interestingRow(INTERESTING_FOLDER);
        expect(dropFolderId('feed', row, [])).to.equal(INTERESTING_FOLDER);
    });

    it('resolveDropTarget keeps the Interesting folder for a folder drag', () => {
        const row = interestingRow(INTERESTING_FOLDER);
        const host = {
            dragging: { kind: 'folder' as const, id: DRAGGED_FOLDER },
            dragTargetEl: row,
            libraryData: { feeds: [] },
        };
        const resolved = resolveDropTarget(host, new DragEvent('drop'));
        expect(resolved.folderId).to.equal(INTERESTING_FOLDER);
    });
});

const FRONT_PAGE_VIEW = 'frontpage';
const ALL_VIEW = 'all';
const ROW_HEIGHT_PX = 20;

describe('folder reorder above and below', () => {
    it('moves a folder below the target when dropping on its lower half', () => {
        const ids = reorderFolderIds(['a', 'b', 'c'], 'a', 'b', 'after');
        expect(ids.join(',')).to.equal('b,a,c');
    });

    it('moves a folder to the end when dropping below the last folder', () => {
        const ids = reorderFolderIds(['a', 'b', 'c'], 'a', 'c', 'after');
        expect(ids.join(',')).to.equal('b,c,a');
    });

    it('moves a folder above the first folder when dropping on its upper half', () => {
        const ids = reorderFolderIds(['a', 'b', 'c'], 'c', 'a', 'before');
        expect(ids.join(',')).to.equal('c,a,b');
    });
});

describe('dragging over Interesting rows', () => {
    function fixture() {
        const root = document.createElement('div');
        const nav = document.createElement('div');
        nav.className = 'nav';
        const allRow = document.createElement('div');
        allRow.setAttribute('data-view-id', ALL_VIEW);
        allRow.style.height = `${ROW_HEIGHT_PX}px`;
        const frontRow = document.createElement('div');
        frontRow.setAttribute('data-view-id', FRONT_PAGE_VIEW);
        frontRow.style.height = `${ROW_HEIGHT_PX}px`;
        const interestingRowEl = interestingRow(INTERESTING_FOLDER);
        interestingRowEl.style.height = `${ROW_HEIGHT_PX}px`;
        const folderRowEl = document.createElement('div');
        folderRowEl.setAttribute('data-folder-id', INTERESTING_FOLDER);
        folderRowEl.style.height = `${ROW_HEIGHT_PX}px`;
        nav.append(allRow, frontRow, interestingRowEl, folderRowEl);
        root.append(nav);
        document.body.append(root);
        return { root, nav, allRow, frontRow, interestingRowEl, folderRowEl };
    }

    function dragOver(host: unknown, nav: HTMLElement, row: HTMLElement, clientY: number): void {
        nav.addEventListener('dragover', (e) => handleDragOver(host as never, e));
        row.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: 4, clientY }));
    }

    afterEach(() => {
        document.body.replaceChildren();
    });

    it('clears the indicator while a view drag crosses Interesting rows', () => {
        const f = fixture();
        const host = {
            dragging: { kind: 'view' as const, id: FRONT_PAGE_VIEW },
            dragTargetEl: null as HTMLElement | null,
            dragPosition: null as 'before' | 'after' | null,
            shadowRoot: f.root,
            libraryData: { feeds: [], folders: [] },
            collapsed: {},
            clearDragOver: () => undefined,
        };
        const frontRect = f.frontRow.getBoundingClientRect();
        dragOver(host, f.nav, f.frontRow, frontRect.bottom - 2);
        expect(host.dragTargetEl).to.equal(f.frontRow);
        expect(host.dragPosition).to.equal('after');
        const intRect = f.interestingRowEl.getBoundingClientRect();
        dragOver(host, f.nav, f.interestingRowEl, intRect.top + 2);
        expect(host.dragTargetEl).to.equal(f.interestingRowEl);
        expect(host.dragPosition).to.equal(null);
        expect(f.interestingRowEl.className).to.not.include('drag-over');
        expect(f.interestingRowEl.className).to.not.include('drop-');
        expect(f.frontRow.className).to.not.include('drop-after');
        handleEndDrag(host as never);
    });

    it('shows the after line when a folder drag crosses to the lower half', () => {
        const f = fixture();
        const host = {
            dragging: { kind: 'folder' as const, id: DRAGGED_FOLDER },
            dragTargetEl: null as HTMLElement | null,
            dragPosition: null as 'before' | 'after' | null,
            shadowRoot: f.root,
            libraryData: { feeds: [], folders: [] },
            collapsed: {},
            clearDragOver: () => undefined,
        };
        const rect = f.folderRowEl.getBoundingClientRect();
        dragOver(host, f.nav, f.folderRowEl, rect.bottom - 2);
        expect(host.dragTargetEl).to.equal(f.folderRowEl);
        expect(host.dragPosition).to.equal('after');
        expect(f.folderRowEl.classList.contains('drop-after')).to.equal(true);
        handleEndDrag(host as never);
    });
});

describe('dragging over folder rows', () => {
    it('keeps a view drag on the nearest view row while crossing folders', () => {
        const root = document.createElement('div');
        const nav = document.createElement('div');
        nav.className = 'nav';
        const mkRow = (attr: string, value: string): HTMLElement => {
            const row = document.createElement('div');
            row.setAttribute(attr, value);
            row.style.height = `${ROW_HEIGHT_PX}px`;
            nav.append(row);
            return row;
        };
        mkRow('data-view-id', ALL_VIEW);
        mkRow('data-view-id', FRONT_PAGE_VIEW);
        const interestingLabel = mkRow('data-view-id', 'interesting');
        const folderRows: HTMLElement[] = [];
        for (let i = 0; i < 10; i++) folderRows.push(mkRow('data-folder-id', `folder-${i}`));
        root.append(nav);
        document.body.append(root);
        const host = {
            dragging: { kind: 'view' as const, id: FRONT_PAGE_VIEW },
            dragTargetEl: null as HTMLElement | null,
            dragPosition: null as 'before' | 'after' | null,
            shadowRoot: root,
            libraryData: { feeds: [], folders: [] },
            collapsed: {},
            clearDragOver: () => undefined,
        };
        nav.addEventListener('dragover', (e) => handleDragOver(host as never, e));
        const firstFolder = folderRows[0]!;
        const rect = firstFolder.getBoundingClientRect();
        firstFolder.dispatchEvent(
            new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: 4, clientY: rect.top + 2 }),
        );
        expect(host.dragTargetEl).to.equal(interestingLabel);
        expect(host.dragPosition).to.equal('after');
        handleEndDrag(host as never);
        document.body.replaceChildren();
    });
});
