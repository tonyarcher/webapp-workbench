import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import { buildHeader } from '../../../src/web-components/app-shell/app-shell-header';

describe('app shell header', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('keeps only Add feed and places it on the right', () => {
        const { root } = buildHeader();
        document.body.append(root);
        const addFeed = root.querySelector<HTMLButtonElement>('.add-feed');
        expect(addFeed).not.to.equal(null);
        expect(addFeed?.getAttribute('aria-label')).to.equal('Add feed');
        expect(root.querySelector('[aria-label="Search"]')).to.equal(null);
        expect(root.querySelector('[aria-label="Search commands"]')).to.equal(null);
        expect(root.querySelector('[aria-label="Save research session"]')).to.equal(null);
        expect(root.textContent).not.to.include('Commands');
        expect(root.textContent).not.to.include('Save research');

        const children = Array.from(root.children);
        const spacer = children.findIndex((child) => child.classList.contains('spacer'));
        const addFeedIndex = children.indexOf(addFeed as Element);
        expect(spacer).to.be.greaterThan(-1);
        expect(addFeedIndex).to.be.greaterThan(spacer);
        expect(addFeedIndex).to.be.lessThan(children.findIndex((child) => child.tagName === 'WB-APPS-BUTTON'));
    });
});
