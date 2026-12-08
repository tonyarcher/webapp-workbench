import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { PopoverMenu } from '../../src/web-components/menu-popover';

const MENU_WIDTH_PX = 100;
const MENU_HEIGHT_PX = 50;
const GAP_PX = 8;
const EDGE_INSET_PX = 10;
const ANCHOR_X = 20;
const ANCHOR_Y = 20;
const TRIGGER_LEFT_PX = 20;
const TRIGGER_TOP_PX = 30;
const TRIGGER_WIDTH_PX = 40;
const TRIGGER_HEIGHT_PX = 10;
const POLL_INTERVAL_MS = 20;
const MAX_POLLS = 25;

async function waitFor(check: () => boolean): Promise<void> {
    for (let i = 0; i < MAX_POLLS; i++) {
        if (check()) return;
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
    throw new Error('condition never became true');
}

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
        // Expected from the measured size: UA popover padding/border add to the styled box.
        expect(node?.style.left).to.equal(`${window.innerWidth - (node?.offsetWidth ?? 0) - GAP_PX}px`);
        expect(node?.style.top).to.equal(`${ANCHOR_Y + GAP_PX}px`);
    });

    it('flips above the anchor near the bottom', () => {
        const menu = makeMenu(() => undefined);
        const anchorY = window.innerHeight - EDGE_INSET_PX;
        menu.sync(true, { x: ANCHOR_X, y: anchorY });
        expect(node?.style.left).to.equal(`${ANCHOR_X}px`);
        expect(node?.style.top).to.equal(`${anchorY - (node?.offsetHeight ?? 0) - GAP_PX}px`);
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
        expect(captured).to.deep.equal({ x: TRIGGER_LEFT_PX, y: TRIGGER_TOP_PX + TRIGGER_HEIGHT_PX });
    });

    it('fires the close callback when the popover hides', async () => {
        let closes = 0;
        const menu = makeMenu(() => {
            closes++;
        });
        menu.sync(true, { x: ANCHOR_X, y: ANCHOR_Y });
        menu.sync(false, null);
        await waitFor(() => closes > 0);
        expect(closes).to.equal(1);
    });
});
