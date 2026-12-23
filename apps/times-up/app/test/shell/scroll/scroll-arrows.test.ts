import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import { attachScrollArrows } from '../../../src/web-components/scroll-arrows';

const ROW_WIDTH_PX = 100;
const CONTENT_WIDTH_PX = 300;
const SCROLLED_LEFT_PX = 80;

describe('attachScrollArrows', () => {
    let row: HTMLElement;
    let arrows: ReturnType<typeof attachScrollArrows>;

    beforeEach(() => {
        row = document.createElement('div');
        row.style.width = `${ROW_WIDTH_PX}px`;
        row.style.overflowX = 'auto';
        const content = document.createElement('div');
        content.style.width = `${CONTENT_WIDTH_PX}px`;
        content.style.height = '10px';
        row.append(content);
        document.body.append(row);
        arrows = attachScrollArrows(row);
        document.body.append(arrows.left, arrows.right);
    });

    afterEach(() => {
        arrows.disconnect();
        row.remove();
    });

    it('hides the left arrow and shows the right one when content overflows', () => {
        arrows.sync();
        expect(arrows.left.hidden).to.equal(true);
        expect(arrows.right.hidden).to.equal(false);
    });

    it('shows the left arrow after the row scrolls', () => {
        row.scrollLeft = SCROLLED_LEFT_PX;
        row.dispatchEvent(new Event('scroll'));
        expect(arrows.left.hidden).to.equal(false);
    });

    it('hides both arrows when the content fits', () => {
        row.style.width = `${CONTENT_WIDTH_PX + ROW_WIDTH_PX}px`;
        arrows.sync();
        expect(arrows.left.hidden).to.equal(true);
        expect(arrows.right.hidden).to.equal(true);
    });

    it('disconnect removes the arrow buttons', () => {
        arrows.disconnect();
        expect(arrows.left.isConnected).to.equal(false);
        expect(arrows.right.isConnected).to.equal(false);
    });
});
