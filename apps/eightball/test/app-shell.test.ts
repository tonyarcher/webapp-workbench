import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/app-shell/app-shell';
import { queryClient, settingsKey } from '../src/query/query';
import { DEFAULT_SETTINGS } from '../src/types';
import { settle, shadow, shadowAll } from './helpers';

const EXPECTED_NAV_LINK_COUNT = 4;

describe('eb-app-shell', () => {
    it('renders the shell skeleton before settings load', async () => {
        const shell = document.createElement('eb-app-shell') as any;
        document.body.appendChild(shell);
        await settle();
        expect(shadowAll(shell, '.nav-link').length).to.equal(EXPECTED_NAV_LINK_COUNT);
        expect(shadow(shell, '.brand')?.textContent).to.equal('Lemmy Scroll');
        shell.remove();
    });

    it('renders dropdowns on Feed but none on Sloup', async () => {
        queryClient.setQueryData(
            settingsKey,
            { ...DEFAULT_SETTINGS, instance: 'example.com' },
            { updatedAt: Date.now() },
        );
        const shell = document.createElement('eb-app-shell') as any;
        document.body.appendChild(shell);
        await settle();
        await settle();
        expect(shadowAll(shell, '.controls select').length).to.be.greaterThan(0);

        location.hash = '#/sloup';
        await settle();
        await settle();
        expect(shadow(shell, '.nav-link.active')?.textContent).to.equal('Sloup');
        expect(shadowAll(shell, '.controls select').length).to.equal(0);

        shell.remove();
        location.hash = '#/';
        queryClient.removeQueries({ queryKey: settingsKey });
    });

    it('reuses the view host and account button across renders', async () => {
        const shell = document.createElement('eb-app-shell') as any;
        document.body.appendChild(shell);
        await settle();
        const host = shadow(shell, '.view-host');
        const account = shadow(shell, 'eb-account-button');
        expect(host).to.exist;
        expect(account).to.exist;

        shell.requestUpdate('manual', null);
        await settle();
        expect(shadow(shell, '.view-host')).to.equal(host);
        expect(shadow(shell, 'eb-account-button')).to.equal(account);
        shell.remove();
    });
});
