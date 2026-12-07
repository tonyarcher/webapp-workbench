// The Interesting options menu lists every folder with an include checkbox.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/interesting-menu/interesting-menu';

type MenuElement = HTMLElement & {
    folders: Array<{ id: string; title: string }>;
    shadow: Record<string, true>;
    open: boolean;
    anchor: { x: number; y: number } | null;
};

function openMenu(shadow: Record<string, true> = {}): { menu: MenuElement; root: ShadowRoot } {
    const menu = document.createElement('interesting-menu') as MenuElement;
    document.body.append(menu);
    menu.folders = [
        { id: 'f1', title: 'Tech' },
        { id: 'f2', title: 'Sport' },
    ];
    menu.shadow = shadow;
    menu.anchor = { x: 1, y: 1 };
    menu.open = true;
    return { menu, root: menu.shadowRoot as ShadowRoot };
}

describe('interesting-menu', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('lists every folder with its include state checked', () => {
        const { root } = openMenu({ f1: true });
        const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect(boxes.length).to.equal(2);
        expect(boxes[0]!.checked).to.equal(true);
        expect(boxes[0]!.getAttribute('aria-label')).to.equal('Include Tech in Interesting');
        expect(boxes[1]!.checked).to.equal(false);
    });

    it('reports include changes with the folder id', () => {
        const { menu, root } = openMenu({});
        let changed: { id: string; checked: boolean } | null = null;
        menu.addEventListener('include-change', (e) => {
            changed = (e as CustomEvent<{ id: string; checked: boolean }>).detail;
        });
        const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        boxes[1]!.click();
        expect(changed).to.deep.equal({ id: 'f2', checked: true });
    });

    it('hides the popover when closed', () => {
        const { menu, root } = openMenu({ f1: true });
        const node = root.querySelector('.menu');
        expect(node?.matches(':popover-open')).to.equal(true);
        menu.open = false;
        expect(node?.matches(':popover-open')).to.equal(false);
        expect(node?.textContent).to.equal('');
    });

    it('keeps a long folder list in a scrolling group', () => {
        const { root } = openMenu({});
        const list = root.querySelector<HTMLElement>('.actions');
        const style = list ? getComputedStyle(list) : null;
        expect(style && style.overflowY).to.equal('auto');
        expect(style && style.maxHeight !== 'none').to.equal(true);
    });

    it('says when there is nothing to include', () => {
        const menu = document.createElement('interesting-menu') as MenuElement;
        document.body.append(menu);
        menu.folders = [];
        menu.shadow = {};
        menu.anchor = { x: 1, y: 1 };
        menu.open = true;
        const root = menu.shadowRoot as ShadowRoot;
        expect(root.textContent).to.include('No folders yet.');
        expect(root.textContent).to.include('Include folders');
    });
});
