import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/feed-list-menu/feed-list-menu';

type Section = { key: string; label: string; visible: boolean; group?: string };
type MenuElement = HTMLElement & {
    sections: Section[];
    open: boolean;
    anchor: { x: number; y: number } | null;
};

const SECTION_COUNT = 3;

function openMenu(): { menu: MenuElement; root: ShadowRoot } {
    const menu = document.createElement('feed-list-menu') as MenuElement;
    document.body.append(menu);
    menu.sections = [
        { key: 'all', label: 'All', visible: true, group: 'Views' },
        { key: 'folders', label: 'Folders', visible: true, group: 'Sections' },
        { key: 'beats', label: 'Beats', visible: false, group: 'Sections' },
    ];
    menu.anchor = { x: 1, y: 1 };
    menu.open = true;
    return { menu, root: menu.shadowRoot as ShadowRoot };
}

describe('feed-list-menu', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('lists row visibility grouped and no add/close buttons', () => {
        const { root } = openMenu();
        const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect(boxes.length).to.equal(SECTION_COUNT);
        expect(boxes[0]!.checked).to.equal(true);
        expect(boxes[0]!.getAttribute('aria-label')).to.equal('Show All');
        expect(boxes[1]!.checked).to.equal(true);
        expect(boxes[2]!.checked).to.equal(false);
        const headings = Array.from(root.querySelectorAll('.group-title')).map((node) => node.textContent);
        expect(headings).to.deep.equal(['Views', 'Sections']);
        expect(root.textContent).not.to.include('Add feed');
        expect(root.textContent).not.to.include('Close');
    });

    it('emits a boolean visibility toggle', () => {
        const { menu, root } = openMenu();
        const seen: unknown[] = [];
        menu.addEventListener('section-toggle', (e) => seen.push((e as CustomEvent).detail));
        root.querySelector<HTMLInputElement>('input[aria-label="Show Folders"]')!.click();
        expect(seen).to.deep.equal([{ key: 'folders', visible: false }]);
    });
});
