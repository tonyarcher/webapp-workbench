import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/app-shell/app-shell';
import { settle, shadow, shadowAll } from './helpers';

const EXPECTED_NAV_LINK_COUNT = 3;

describe('lvs-app-shell', () => {
    it('renders the shell skeleton before settings load', async () => {
        const shell = document.createElement('lvs-app-shell') as any;
        document.body.appendChild(shell);
        await settle();
        expect(shadowAll(shell, '.nav-link').length).to.equal(EXPECTED_NAV_LINK_COUNT);
        expect(shadow(shell, '.brand')?.textContent).to.equal('Lemmy Scroll');
        shell.remove();
    });

    it('reuses the view host and account button across renders', async () => {
        const shell = document.createElement('lvs-app-shell') as any;
        document.body.appendChild(shell);
        await settle();
        const host = shadow(shell, '.view-host');
        const account = shadow(shell, 'lvs-account-button');
        expect(host).to.exist;
        expect(account).to.exist;

        shell.requestUpdate('manual', null);
        await settle();
        expect(shadow(shell, '.view-host')).to.equal(host);
        expect(shadow(shell, 'lvs-account-button')).to.equal(account);
        shell.remove();
    });
});
