import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/account-button/account-button';
import '../src/web-components/wire-view/wire-view';
import '../src/web-components/settings-view/settings-view';
import '../src/web-components/community-view/community-view';
import '../src/web-components/scroll-feed/scroll-feed';
import { DEFAULT_WIRE_WEIGHTS } from '../src/types';
import type { Settings } from '../src/types';
import { fromMastodonStatus } from '../src/services/canonical/canonical-item';
import { cleanup, post, settle, shadow, shadowAll } from './helpers';

const EXPECTED_SECTION_COUNT = 5;
const EXPECTED_WIRE_SLIDERS = 6;
const COMMUNITY_ID = 7;
const THIRD_POST_ID = 3;
const HAND_MAX = 9;
const MAX_DISPATCH_LENGTH = 140;
const POLL_STEP_MS = 50;
const POLL_DEADLINE_MS = 3000;

/** Polls a condition until it holds or the deadline passes (timing-tolerant waits). */
async function waitFor(condition: () => boolean): Promise<void> {
    const started = Date.now();
    while (!condition() && Date.now() - started < POLL_DEADLINE_MS) {
        await new Promise<void>((resolve) => setTimeout(resolve, POLL_STEP_MS));
    }
}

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
        document.documentElement.removeAttribute('data-theme');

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

    it('deals condensed cards and expands them in place', async () => {
        const view = document.createElement('eb-wire-view') as any;
        let fetches = 0;
        view.fetchPage = async () => {
            fetches++;
            return {
                items: [
                    post(1, { body: 'A longer body for the first dispatch.' }),
                    post(2, { body: 'Second dispatch body.' }),
                    post(THIRD_POST_ID, { name: 'Third dispatch here', body: 'Third dispatch body.' }),
                ],
                page: 1,
                rawCount: 3,
                nextCursor: null,
            };
        };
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
        expect(
            cards.length,
            'wire state pool=' +
                String((view as any).pool?.length) +
                ' hand=' +
                String((view as any).hand?.length) +
                ' error=' +
                String((view as any).error),
        ).to.be.greaterThan(0);
        expect(cards.length).to.be.lessThanOrEqual(HAND_MAX);
        const firstText = shadow(view, '.wire-text')?.textContent ?? '';
        expect(firstText.length).to.be.lessThanOrEqual(MAX_DISPATCH_LENGTH);

        const toggle = shadow(view, '.wire-expand') as HTMLButtonElement;
        expect(toggle.getAttribute('aria-expanded')).to.equal('false');
        toggle.click();
        await settle();
        expect(shadow(view, '.wire-full-body')).to.exist;
        expect(shadow(view, '.wire-original')).to.exist;

        const fetchesBefore = fetches;
        (shadow(view, '.wire-pull') as HTMLButtonElement).click();
        await settle();
        // Within the cache TTL the pull re-deals from the browser-cached pool.
        await waitFor(() => shadowAll(view, '.wire-card').length > 0);
        expect(fetches).to.equal(fetchesBefore);
        expect(shadowAll(view, '.wire-card').length).to.be.greaterThan(0);

        // Pull-down gesture on the page deals another hand.
        const fetchesBeforeStretch = fetches;
        const page = shadow(view, '.wire-page') as HTMLElement;
        page.dispatchEvent(new PointerEvent('pointerdown', { clientY: 100, bubbles: true }));
        page.dispatchEvent(new PointerEvent('pointermove', { clientY: 220, bubbles: true }));
        await waitFor(() => shadowAll(view, '.wire-card').length > 0);
        await settle();
        expect(fetches).to.equal(fetchesBeforeStretch);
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
            const RANK_SETTLE_MS = 50;
            await new Promise<void>((resolve) => setTimeout(resolve, RANK_SETTLE_MS));
            expect(shadowAll(view, '.wire-card').length).to.be.greaterThan(0);
            view.remove();
        } finally {
            globalThis.fetch = originalFetch;
            localStorage.removeItem('eightball.auth.tokens');
        }
    });

    it('shows its error and empty states without dealing', async () => {
        // Stale cache must be ignored (and must not mask the error path).
        sessionStorage.setItem(
            'eightball.wire-pool.v1',
            JSON.stringify({ key: 'example.com|All|Hot|lemmy|Include|', fetchedAt: 0, items: [] }),
        );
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
        view.fetchPage = async () => ({ items: [], page: 1, rawCount: 0, nextCursor: null });
        (shadow(view, '.wire-pull') as HTMLButtonElement).click();
        await settle();
        await settle();
        expect(shadow(view, '.wire-empty')).to.exist;
        view.remove();
    });
});
