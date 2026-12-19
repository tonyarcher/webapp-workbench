import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import { buildHeader } from '../../../src/web-components/app-shell/app-shell-header';

describe('app-shell header notifications order', () => {
    it('places notifications between apps and account', () => {
        const nodes = buildHeader({ onSignIn: () => {}, openPalette: () => {} });
        const tags = Array.from(nodes.root.children).map((node) => node.tagName.toLowerCase());
        const appsIndex = tags.indexOf('wb-apps-button');
        const notificationsIndex = tags.indexOf('wb-notifications-button');
        const accountIndex = tags.indexOf('wb-account-menu');
        expect(appsIndex).to.be.greaterThan(-1);
        expect(notificationsIndex).to.equal(appsIndex + 1);
        expect(accountIndex).to.equal(notificationsIndex + 1);
        nodes.resizeObserver.disconnect();
    });
});
