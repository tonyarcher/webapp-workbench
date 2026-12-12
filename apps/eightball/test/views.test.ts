import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/account-button/account-button';
import '../src/web-components/settings-view/settings-view';
import '../src/web-components/community-view/community-view';
import '../src/web-components/scroll-feed/scroll-feed';
import type { Settings } from '../src/types';
import { cleanup, settle, shadow, shadowAll } from './helpers';

const EXPECTED_SECTION_COUNT = 4;
const COMMUNITY_ID = 7;

const settings: Settings = {
    instance: 'example.com',
    feedType: 'All',
    communityType: 'All',
    postSort: 'Hot',
    communitySort: 'Hot',
    nsfwFilter: 'Include',
    viewMode: 'list',
};

describe('eb-account-button', () => {
    afterEach(cleanup);

    it('disables login until an instance and software are known', async () => {
        const button = document.createElement('eb-account-button') as any;
        document.body.appendChild(button);
        await settle();
        const toggle = shadow(button, '.login-toggle') as HTMLButtonElement;
        expect(toggle.disabled).to.equal(true);
        expect(toggle.title).to.equal('Connect an instance first');
        expect(shadow(button, '.login-dropdown')).to.equal(null);

        button.software = 'lemmy';
        button.instance = 'example.com';
        await settle();
        const enabled = shadow(button, '.login-toggle') as HTMLButtonElement;
        expect(enabled.disabled).to.equal(false);
        expect(enabled.title).to.equal('Log in to this instance');
        button.remove();
    });

    it('opens the login form with username, password, and 2FA fields', async () => {
        const button = document.createElement('eb-account-button') as any;
        button.instance = 'example.com';
        button.software = 'lemmy';
        document.body.appendChild(button);
        await settle();
        (shadow(button, '.login-toggle') as HTMLButtonElement).click();
        await settle();

        expect(shadow(button, '.login-dropdown')).to.exist;
        expect(shadow(button, '.account-username')).to.exist;
        expect(shadow(button, '.account-password')).to.exist;
        expect(shadow(button, '.account-totp')).to.exist;
        expect(shadow(button, '.login-submit')?.textContent).to.equal('Log in');

        const piefed = document.createElement('eb-account-button') as any;
        piefed.instance = 'example.com';
        piefed.software = 'piefed';
        document.body.appendChild(piefed);
        await settle();
        (shadow(piefed, '.login-toggle') as HTMLButtonElement).click();
        await settle();
        expect(shadow(piefed, '.account-totp')).to.equal(null);
        piefed.remove();
        button.remove();
    });

    it('keeps focus and value while typing in the password field', async () => {
        const button = document.createElement('eb-account-button') as any;
        button.instance = 'example.com';
        button.software = 'lemmy';
        document.body.appendChild(button);
        await settle();
        (shadow(button, '.login-toggle') as HTMLButtonElement).click();
        await settle();
        const password = shadow(button, '.account-password') as HTMLInputElement;
        password.focus();
        password.value = 'secret';
        password.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(button.shadowRoot.activeElement).to.equal(password);
        expect((shadow(button, '.account-password') as HTMLInputElement).value).to.equal('secret');
        button.remove();
    });

    it('validates empty credentials without calling the API', async () => {
        const button = document.createElement('eb-account-button') as any;
        button.instance = 'example.com';
        button.software = 'lemmy';
        document.body.appendChild(button);
        await settle();
        (shadow(button, '.login-toggle') as HTMLButtonElement).click();
        await settle();
        const form = shadow(button, '.login-dropdown') as HTMLFormElement;
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await settle();
        expect(shadow(button, '.account-error')?.textContent).to.equal('Enter your username and password.');
        button.remove();
    });

    it('offers Mastodon sign-in without a password field', async () => {
        localStorage.removeItem('eightball.auth.tokens');
        const button = document.createElement('eb-account-button') as any;
        button.instance = 'mast.example';
        button.software = 'mastodon';
        document.body.appendChild(button);
        await settle();
        (shadow(button, '.login-toggle') as HTMLButtonElement).click();
        await settle();
        expect(shadow(button, '.account-hint')).to.exist;
        expect(shadow(button, '.account-username')).to.equal(null);
        expect(shadow(button, '.account-password')).to.equal(null);
        expect(shadow(button, '.login-submit')?.textContent).to.equal('Continue to sign in');
        button.remove();
    });

    it('shows the workbench sign-in chip when signed out of Eightball identity', async () => {
        localStorage.removeItem('eightball.auth.tokens');
        const button = document.createElement('eb-account-button') as any;
        button.instance = 'example.com';
        button.software = 'lemmy';
        document.body.appendChild(button);
        await settle();
        const signIn = shadow(button, '.wb-signin') as HTMLButtonElement;
        expect(signIn).to.exist;
        expect(signIn.textContent).to.equal('Sign in to Eightball');
        expect(shadow(button, '.wb-signout')).to.equal(null);
        button.remove();
    });

    it('shows the workbench account name and sign-out when signed in', async () => {
        const payload = btoa(JSON.stringify({ preferred_username: 'tony' }))
            .replaceAll('+', '-')
            .replaceAll('/', '_')
            .replace(/=+$/, '');
        localStorage.setItem(
            'eightball.auth.tokens',
            JSON.stringify({ access: 'h.' + payload + '.s', refresh: 'rt', exp: 9999999999 }),
        );
        const button = document.createElement('eb-account-button') as any;
        button.instance = 'example.com';
        button.software = 'lemmy';
        document.body.appendChild(button);
        await settle();
        expect(shadow(button, '.wb-name')?.textContent).to.equal('tony');
        expect(shadow(button, '.wb-signout')).to.exist;
        expect(shadow(button, '.wb-signin')).to.equal(null);
        button.remove();
        localStorage.removeItem('eightball.auth.tokens');
    });
});

describe('eb-settings-view', () => {
    afterEach(cleanup);

    it('renders the sections and keeps the instance input stable while typing', async () => {
        const view = document.createElement('eb-settings-view') as any;
        view.settings = settings;
        document.body.appendChild(view);
        await settle();

        expect(shadowAll(view, '.section').length).to.equal(EXPECTED_SECTION_COUNT);
        const input = shadow(view, '.instance-input') as HTMLInputElement;
        expect(input.value).to.equal('example.com');
        input.value = 'typed.example';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(shadow(view, '.instance-input')).to.equal(input);
        expect(input.value, 'focused value is preserved').to.equal('typed.example');

        const save = shadow(view, '.save-button') as HTMLButtonElement;
        expect(save.textContent).to.equal('Add server');
        expect(shadow(view, '.clear-button')).to.equal(null);
        view.remove();
    });

    it('rejects an invalid instance URL with an error message', async () => {
        const view = document.createElement('eb-settings-view') as any;
        view.settings = settings;
        document.body.appendChild(view);
        await settle();
        const input = shadow(view, '.instance-input') as HTMLInputElement;
        input.value = 'not a host';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        (shadow(view, '.save-button') as HTMLButtonElement).click();
        await settle();
        expect(shadow(view, '.form-error')?.textContent).to.contain('valid instance URL');
        view.remove();
    });
});

describe('eb-community-view', () => {
    afterEach(cleanup);

    it('renders the community header and reuses the active feed element', async () => {
        const view = document.createElement('eb-community-view') as any;
        view.instance = 'example.com';
        view.communityId = COMMUNITY_ID;
        document.body.appendChild(view);
        await settle();

        expect(shadow(view, '.community-header')).to.exist;
        const list = shadow(view, 'eb-post-list');
        expect(list).to.exist;
        expect((list as any).communityId).to.equal(COMMUNITY_ID);

        view.viewMode = 'scroll';
        await settle();
        expect(shadow(view, 'eb-scroll-feed')).to.exist;
        expect((shadow(view, 'eb-scroll-feed') as any).communityId).to.equal(COMMUNITY_ID);
        view.remove();
    });
});

describe('eb-scroll-feed', () => {
    afterEach(cleanup);

    it('mounts a single viewport and patches its props without remounting', async () => {
        const view = document.createElement('eb-scroll-feed') as any;
        view.instance = 'example.com';
        document.body.appendChild(view);
        await settle();
        const viewport = shadow(view, 'vsc-scroll-viewport');
        expect(viewport).to.exist;

        view.sort = 'New';
        await settle();
        expect(shadow(view, 'vsc-scroll-viewport')).to.equal(viewport);
        view.remove();
    });
});
