import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/account-button/account-button';
import '../src/web-components/settings-view/settings-view';
import '../src/web-components/community-view/community-view';
import '../src/web-components/community-list/community-list';
import { queryClient } from '../src/query/query-client';
import { communityKey, popularServersKey, serversKey } from '../src/query/query-keys';
import type { Settings } from '../src/types';
import { community, settle, shadow, shadowAll } from './helpers';

const RENDER_SETTLE_MS = 450;
const COMMUNITY_ID = 4;

const settings: Settings = {
    instance: 'example.com',
    feedType: 'All',
    communityType: 'All',
    postSort: 'Hot',
    communitySort: 'Hot',
    nsfwFilter: 'Include',
    viewMode: 'list',
};

describe('account button edge paths', () => {
    it('closes the dropdown on an outside pointerdown', async () => {
        const button = document.createElement('lvs-account-button') as any;
        button.instance = 'example.com';
        button.software = 'lemmy';
        document.body.appendChild(button);
        await settle();
        (shadow(button, '.login-toggle') as HTMLButtonElement).click();
        await settle();
        expect(shadow(button, '.login-dropdown')).to.exist;

        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        await settle();
        expect(shadow(button, '.login-dropdown')).to.equal(null);
        button.remove();
    });

    it('keeps the dropdown open for a pointerdown inside it', async () => {
        const button = document.createElement('lvs-account-button') as any;
        button.instance = 'example.com';
        button.software = 'lemmy';
        document.body.appendChild(button);
        await settle();
        (shadow(button, '.login-toggle') as HTMLButtonElement).click();
        await settle();
        const input = shadow(button, '.account-username') as HTMLInputElement;
        input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        await settle();
        expect(shadow(button, '.login-dropdown')).to.exist;
        button.remove();
    });
});

describe('settings view edge paths', () => {
    it('renders saved servers and popular cards from cached queries', async () => {
        queryClient.setQueryData(serversKey, [
            { host: 'example.com', name: 'Example', software: 'lemmy', addedAt: 1, lastUsedAt: 2 },
        ]);
        queryClient.setQueryData(popularServersKey, [{ host: 'popular.example', name: 'Popular', nsfw: true }]);
        const view = document.createElement('lvs-settings-view') as any;
        view.settings = settings;
        view.software = 'piefed';
        document.body.appendChild(view);
        await settle();
        await settle();

        expect(shadowAll(view, '.server-row').length).to.equal(1);
        expect(shadow(view, '.active-mark')?.textContent).to.equal('Active');
        expect(shadowAll(view, '.popular-card').length).to.equal(1);
        expect(shadow(view, '.nsfw-badge')?.textContent).to.equal('NSFW');
        expect(shadowAll(view, '.section-hint').some((node) => node.textContent?.includes('Connected to'))).to.equal(
            true,
        );
        view.remove();
    });

    it('debounces community search input', async () => {
        const list = document.createElement('lvs-community-list') as any;
        list.instance = 'example.com';
        document.body.appendChild(list);
        await settle();
        const input = shadow(list, '.search-input') as HTMLInputElement;
        input.value = 'query';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise<void>((resolve) => setTimeout(resolve, RENDER_SETTLE_MS));
        await settle();
        expect(list.search).to.equal('query');
        list.remove();
    });
});

describe('community view edge paths', () => {
    it('renders banner, icon, actor link, and description when cached', async () => {
        queryClient.setQueryData(
            communityKey('example.com', COMMUNITY_ID, 'lemmy'),
            community(COMMUNITY_ID, {
                icon: 'https://example.com/icon.png',
                banner: 'https://example.com/banner.png',
                description: 'A description',
                actorId: 'https://example.com/c/community4',
                local: true,
            }),
        );
        const view = document.createElement('lvs-community-view') as any;
        view.instance = 'example.com';
        view.communityId = COMMUNITY_ID;
        document.body.appendChild(view);
        await settle();
        await settle();

        expect(shadow(view, '.community-banner')).to.exist;
        expect(shadow(view, '.community-icon img')).to.exist;
        expect(shadow(view, '.community-name')?.textContent).to.equal('!community4 · local');
        expect(shadow(view, '.community-description')?.textContent).to.equal('A description');
        const link = shadow(view, '.external-link') as HTMLAnchorElement;
        expect(link?.getAttribute('href')).to.equal('https://example.com/c/community4');
        view.remove();
    });
});
