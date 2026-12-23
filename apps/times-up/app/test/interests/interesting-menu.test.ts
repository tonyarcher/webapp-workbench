// The Interesting options menu lists every folder with an include checkbox.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/interesting-menu/interesting-menu';

const EXPECTED_CHECKBOXES = 3;

type MenuElement = HTMLElement & {
    folders: Array<{ id: string; title: string }>;
    shadow: Record<string, true>;
    unreadOnly: boolean;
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

    it('lists the unread toggle and every folder with its include state checked', () => {
        const { root } = openMenu({ f1: true });
        const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect(boxes.length).to.equal(EXPECTED_CHECKBOXES);
        expect(boxes[0]!.checked).to.equal(true);
        expect(boxes[0]!.getAttribute('aria-label')).to.equal('Show unread Interesting only');
        expect(boxes[1]!.checked).to.equal(true);
        expect(boxes[1]!.getAttribute('aria-label')).to.equal('Include Tech in Interesting');
        expect(boxes[2]!.checked).to.equal(false);
    });

    it('emits the unread toggle as a boolean', () => {
        const { menu, root } = openMenu();
        const seen: unknown[] = [];
        menu.addEventListener('unread-only-change', (e) => seen.push((e as CustomEvent).detail));
        const box = root.querySelector<HTMLInputElement>('input[aria-label="Show unread Interesting only"]');
        box!.click();
        expect(seen).to.deep.equal([false]);
    });
});
