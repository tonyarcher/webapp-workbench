import './test-setup';
import { expect } from '@esm-bundle/chai';
import { menuPlacement } from '../src/web-components/menu-popover';

const VIEWPORT = { width: 1000, height: 800 };
const MENU = { width: 200, height: 300 };
const TALL_MENU = { width: 200, height: 900 };
const GAP = 8;
const ANCHOR_X = 100;
const ANCHOR_Y = 100;
const TRIGGER_WIDTH = 80;
const TRIGGER_HEIGHT = 40;
const NEAR_RIGHT = 900;
const NEAR_BOTTOM = 700;
const MIDDLE = 400;

describe('menu placement', () => {
    it('opens below the trigger with its left edge when there is room', () => {
        const placement = menuPlacement({ x: ANCHOR_X, y: ANCHOR_Y }, MENU, VIEWPORT);
        expect(placement.left).to.equal(ANCHOR_X);
        expect(placement.top).to.equal(ANCHOR_Y + GAP);
    });

    it('keeps the menu off the left edge', () => {
        const placement = menuPlacement({ x: 0, y: ANCHOR_Y }, MENU, VIEWPORT);
        expect(placement.left).to.equal(GAP);
    });

    it('right-aligns instead of overflowing the right edge', () => {
        const placement = menuPlacement({ x: NEAR_RIGHT, y: ANCHOR_Y, width: TRIGGER_WIDTH }, MENU, VIEWPORT);
        expect(placement.left).to.equal(NEAR_RIGHT + TRIGGER_WIDTH - MENU.width);
    });

    it('flips above the trigger when below has no room', () => {
        const placement = menuPlacement({ x: ANCHOR_X, y: NEAR_BOTTOM, height: TRIGGER_HEIGHT }, MENU, VIEWPORT);
        const triggerTop = NEAR_BOTTOM - TRIGGER_HEIGHT;
        expect(placement.top).to.equal(triggerTop - GAP - MENU.height);
    });

    it('caps the height and scrolls when neither side fits', () => {
        const placement = menuPlacement({ x: ANCHOR_X, y: MIDDLE, height: TRIGGER_HEIGHT }, TALL_MENU, VIEWPORT);
        expect(placement.maxHeight).to.be.lessThan(TALL_MENU.height);
        expect(placement.maxHeight).to.be.greaterThan(0);
        expect(placement.top).to.be.at.least(GAP);
    });
});
