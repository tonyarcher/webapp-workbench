import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { PopoverMenu } from '../../src/web-components/menu-popover';

const MENU_WIDTH_PX = 100;
const MENU_HEIGHT_PX = 50;
const GAP_PX = 8;
const EDGE_INSET_PX = 10;
const ANCHOR_Y = 20;
const TRIGGER_LEFT_PX = 20;
const TRIGGER_TOP_PX = 30;
const TRIGGER_WIDTH_PX = 40;
const TRIGGER_HEIGHT_PX = 10;

describe('PopoverMenu', () => {
    let node: HTMLElement | undefined;

    afterEach(() => {
        node?.remove();
        node = undefined;
    });

    function makeMenu(onClose: () => void): PopoverMenu {
        node = document.createElement('div');
        node.style.width = `${MENU_WIDTH_PX}px`;
        node.style.height = `${MENU_HEIGHT_PX}px`;
        document.body.append(node);
        return PopoverMenu.forNode(node, onClose);
    }

    it('places below the anchor and clamps to the right edge', () => {
        const menu = makeMenu(() => undefined);
        menu.sync(true, { x: window.innerWidth - EDGE_INSET_PX, y: ANCHOR_Y });
        // A width-less anchor right-aligns the menu to the anchor point, not
        // to a fixed edge inset; the menu stays inside the viewport either way.
        expect(node?.style.left).to.equal(`${window.innerWidth - EDGE_INSET_PX - (node?.offsetWidth ?? 0)}px`);
        expect(node?.style.top).to.equal(`${ANCHOR_Y + GAP_PX}px`);
    });

    it('anchors to the trigger bottom edge', () => {
        const button = document.createElement('button');
        button.style.position = 'fixed';
        button.style.left = `${TRIGGER_LEFT_PX}px`;
        button.style.top = `${TRIGGER_TOP_PX}px`;
        button.style.width = `${TRIGGER_WIDTH_PX}px`;
        button.style.height = `${TRIGGER_HEIGHT_PX}px`;
        document.body.append(button);
        let captured: { x: number; y: number } | undefined;
        button.addEventListener('click', (e) => {
            captured = PopoverMenu.anchorFromEvent(e as MouseEvent);
        });
        button.click();
        button.remove();
        expect(captured).to.deep.equal({
            x: TRIGGER_LEFT_PX,
            y: TRIGGER_TOP_PX + TRIGGER_HEIGHT_PX,
            width: TRIGGER_WIDTH_PX,
            height: TRIGGER_HEIGHT_PX,
        });
    });
});
