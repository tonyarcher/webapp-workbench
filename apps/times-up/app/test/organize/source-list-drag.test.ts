import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { autoScrollStep } from '../../src/web-components/source-list/interaction/source-list-drag';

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
