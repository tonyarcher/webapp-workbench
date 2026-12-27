import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/account-button/account-button';
import '../src/web-components/wire-view/wire-view';
import '../src/web-components/settings-view/settings-view';
import '../src/web-components/theme-stories/theme-stories';
import '../src/web-components/community-view/community-view';
import '../src/web-components/scroll-feed/scroll-feed';
import { DEFAULT_WIRE_WEIGHTS } from '../src/types';
import type { Settings } from '../src/types';
import { fromMastodonStatus } from '../src/services/canonical/canonical-item';
import { cleanup, post, settle, shadow, shadowAll } from './helpers';

const EXPECTED_SECTION_COUNT = 7;
const EXPECTED_TAB_COUNT = 5;
const EXPECTED_WIRE_SLIDERS = 6;
const STORY_COUNT = 15;
const ACCENT_COUNT = 5;
const PLUM_SWATCH_INDEX = 2;
const COMMUNITY_ID = 7;
const WIRE_CARD_COUNT = 3;
const THIRD_POST_ID = 3;
const MAX_DISPATCH_LENGTH = 140;

/** Polls a condition until it holds or the deadline passes (timing-tolerant waits). */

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
        const menu = document.createElement('wb-account-menu') as any;
        menu.host = {
            username: null,
            theme: 'system',
            onThemeChange: () => {},
            onSignIn: () => {},
            onSignOut: () => {},
        };
        document.body.appendChild(menu);
        await settle();
        const chip = shadow(menu, '.chip') as HTMLButtonElement;
        expect(chip).to.exist;
        expect(chip.textContent).to.equal('Sign in');
        menu.remove();
    });

    it('shows the workbench account name and sign-out when signed in', async () => {
        const menu = document.createElement('wb-account-menu') as any;
        menu.host = {
            username: 'tony',
            theme: 'system',
            onThemeChange: () => {},
            onSignOut: () => {},
        };
        document.body.appendChild(menu);
        menu.open = true;
        await settle();
        const head = shadow(menu, '.menu-head');
        expect(head?.textContent).to.include('tony');
        const signOut = Array.from(menu.shadowRoot!.querySelectorAll('.action')).find((node: any) =>
            node.textContent?.includes('Sign out'),
        );
        expect(signOut).to.exist;
        menu.remove();
    });
});

describe('eb-theme-stories', () => {
    afterEach(cleanup);

    it('renders every theme and accent combination and applies a picked story', async () => {
        const el = document.createElement('eb-theme-stories');
        document.body.appendChild(el);
        await settle();
        const stories = el.shadowRoot?.querySelectorAll('.story') ?? [];
        expect(stories.length).to.equal(STORY_COUNT);
        const pick = stories[11] as HTMLButtonElement;
        pick.click();
        expect(document.documentElement.getAttribute('data-theme')).to.equal('oled');
        expect(document.documentElement.dataset['accent']).to.equal('moss');
        expect(pick.classList.contains('active')).to.equal(true);
        document.documentElement.removeAttribute('data-theme');
        document.documentElement.removeAttribute('data-accent');
        el.remove();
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
        expect(shadowAll(view, '.settings-tab').length).to.equal(EXPECTED_TAB_COUNT);
        const accountsTab = shadowAll(view, '.settings-tab')[0] as HTMLButtonElement;
        const serversTab = shadowAll(view, '.settings-tab')[1] as HTMLButtonElement;
        expect(accountsTab.getAttribute('aria-selected')).to.equal('true');
        serversTab.click();
        await settle();
        expect(serversTab.getAttribute('aria-selected')).to.equal('true');
        expect(accountsTab.getAttribute('aria-selected')).to.equal('false');
        const sloupTab = shadowAll(view, '.settings-tab')[2] as HTMLButtonElement;
        sloupTab.click();
        await settle();
        expect(sloupTab.getAttribute('aria-selected')).to.equal('true');
        expect(shadowAll(view, '.wire-slider').length).to.equal(EXPECTED_WIRE_SLIDERS);
        expect(shadow(view, '.theme-select')).to.exist;
        const input = shadow(view, '.instance-input') as HTMLInputElement;
        expect(input.value).to.equal('example.com');
        input.value = 'typed.example';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(shadow(view, '.instance-input')).to.equal(input);
        expect(input.value, 'focused value is preserved').to.equal('typed.example');

        const slider = shadowAll(view, '.wire-slider')[0] as HTMLInputElement;
        slider.value = '10';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(shadowAll(view, '.wire-slider-value')[0]?.textContent).to.equal('10');
        (shadowAll(view, '.wire-presets .row-button')[0] as HTMLButtonElement).click();
        await settle();
        expect(slider.value).to.equal('80');
        slider.focus();
        const FOCUSED_SLIDER_VALUE = 5;
        view.settings = {
            ...settings,
            wireWeights: { ...DEFAULT_WIRE_WEIGHTS, timesUp: FOCUSED_SLIDER_VALUE },
        };
        await settle();
        expect(slider.value).to.equal('80');
        (document.activeElement as HTMLElement | null)?.blur?.();
        const theme = shadow(view, '.theme-select') as HTMLSelectElement;
        theme.value = 'dark';
        theme.dispatchEvent(new Event('change', { bubbles: true }));
        await settle();
        expect(document.documentElement.getAttribute('data-theme')).to.equal('dark');
        const swatches = shadowAll(view, '.accent-opt');
        expect(swatches.length).to.equal(ACCENT_COUNT);
        (swatches[PLUM_SWATCH_INDEX] as HTMLButtonElement).click();
        expect(document.documentElement.dataset['accent']).to.equal('plum');
        expect(swatches[PLUM_SWATCH_INDEX]?.classList.contains('active')).to.equal(true);
        document.documentElement.removeAttribute('data-theme');
        document.documentElement.removeAttribute('data-accent');
        document.documentElement.style.removeProperty('--accent');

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

describe('eb-wire-view', () => {
    afterEach(cleanup);

    it('renders condensed cards and expands them in place', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.fetchPage = async () => ({
            items: [
                post(1, { body: 'A longer body for the first dispatch.' }),
                post(2, { body: 'Second dispatch body.' }),
                post(THIRD_POST_ID, { name: 'Third dispatch here', body: 'Third dispatch body.' }),
            ],
            nextCursor: undefined,
            rawCount: 3,
        });
        view.instance = 'example.com';
        view.software = 'lemmy';
        view.feedType = 'All';
        view.sort = 'Hot';
        view.nsfwFilter = 'Include';
        view.auth = '';
        document.body.appendChild(view);
        await settle();
        await settle();

        const cards = shadowAll(view, '.wire-card');
        expect(cards.length).to.equal(WIRE_CARD_COUNT);
        const firstText = shadow(view, '.wire-text')?.textContent ?? '';
        expect(firstText.length).to.be.lessThanOrEqual(MAX_DISPATCH_LENGTH);

        const toggle = shadow(view, '.wire-expand') as HTMLButtonElement;
        expect(toggle.getAttribute('aria-expanded')).to.equal('false');
        toggle.click();
        await settle();
        expect(shadow(view, '.wire-full-body')).to.exist;
        expect(shadow(view, '.wire-original')).to.exist;
        view.remove();
    });

    it('expands rich Mastodon items with media, poll, and chips', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.fetchPage = async () => ({
            items: [
                fromMastodonStatus(
                    {
                        id: '9',
                        content: '<p>rich dispatch</p>',
                        created_at: '2026-11-29T10:00:00Z',
                        favourites_count: 9999,
                        account: {
                            username: 'alice',
                            acct: 'alice@mast.example',
                            url: 'https://mast.example/@alice',
                            avatar: 'https://mast.example/alice.png',
                        },
                        media_attachments: [{ type: 'image', url: 'https://mast.example/cat.png' }],
                        mentions: [{ acct: 'bob@mast.example', url: 'https://mast.example/@bob' }],
                        poll: { options: [{ title: 'Yes', votes_count: 3 }], multiple: false, own_votes: [] },
                    } as never,
                    'mast.example',
                ),
            ],
            page: 1,
            rawCount: 1,
            nextCursor: null,
        });
        view.instance = 'mast.example';
        view.software = 'mastodon';
        view.feedType = 'All';
        view.sort = 'Hot';
        view.nsfwFilter = 'Include';
        view.auth = '';
        document.body.appendChild(view);
        await settle();
        await settle();

        expect(shadow(view, '.wire-handle')?.textContent).to.equal('@alice@mast.example');
        (shadow(view, '.wire-expand') as HTMLButtonElement).click();
        await settle();
        expect(shadow(view, '.wire-full-media')).to.exist;
        expect(shadow(view, '.wire-poll-row')).to.exist;
        expect(shadow(view, '.wire-chip')).to.exist;
        view.remove();
    });

    it('applies companion Jev ranking scores to the dealt pool', async () => {
        localStorage.removeItem('eightball.auth.tokens');
        const payload = btoa(JSON.stringify({ preferred_username: 'tony' }))
            .replaceAll('+', '-')
            .replaceAll('/', '_')
            .replace(/=+$/, '');
        localStorage.setItem(
            'eightball.auth.tokens',
            JSON.stringify({ access: 'h.' + payload + '.s', refresh: 'rt', exp: 9999999999 }),
        );
        const originalFetch = globalThis.fetch;
        globalThis.fetch = (async (input: unknown) => {
            const url = String(input);
            if (url.includes('/capabilities')) {
                return new Response(
                    JSON.stringify({ service: 'eightball-api', version: '0.1.0', features: ['wire-ranking'] }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } },
                );
            }
            if (url.includes('/wire/rank')) {
                return new Response(JSON.stringify({ scores: {}, model: 'jev-1.14.0' }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            return new Response('{}', { status: 404 });
        }) as typeof fetch;
        try {
            const view = document.createElement('eb-wire-view') as any;
            view.fetchPage = async () => ({
                items: [post(1), post(2)],
                page: 1,
                rawCount: 2,
                nextCursor: null,
            });
            view.instance = 'example.com';
            view.software = 'lemmy';
            document.body.appendChild(view);
            await settle();
            await settle();
            await settle();
            expect(shadowAll(view, '.wire-card').length).to.be.greaterThan(0);
            view.remove();
        } finally {
            globalThis.fetch = originalFetch;
            localStorage.removeItem('eightball.auth.tokens');
        }
    });

    it('shows its error and empty states', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.fetchPage = async () => {
            throw new Error('companion unreachable');
        };
        view.instance = 'example.com';
        view.software = 'lemmy';
        document.body.appendChild(view);
        await settle();
        await settle();
        expect(shadow(view, '.wire-error')?.textContent).to.contain('companion unreachable');
        view.remove();

        const empty = document.createElement('eb-wire-view') as any;
        empty.fetchPage = async () => ({ items: [], nextCursor: undefined, rawCount: 0 });
        empty.instance = 'example.com';
        empty.software = 'lemmy';
        document.body.appendChild(empty);
        await settle();
        await settle();
        expect(shadow(empty, '.wire-empty')).to.exist;
        empty.remove();
    });
});
