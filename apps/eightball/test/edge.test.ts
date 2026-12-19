import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/account-button/account-button';
import '../src/web-components/settings-view/settings-view';
import '../src/web-components/community-view/community-view';
import { queryClient } from '../src/query/query-client';
import { communityKey, popularServersKey, serversKey } from '../src/query/query-keys';
import type { Settings } from '../src/types';
import { community, settle, shadow, shadowAll } from './helpers';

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
        const button = document.createElement('eb-account-button') as any;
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
});

describe('settings view edge paths', () => {
    it('renders saved servers and popular cards from cached queries', async () => {
        queryClient.setQueryData(serversKey, [
            { host: 'example.com', name: 'Example', software: 'lemmy', addedAt: 1, lastUsedAt: 2 },
        ]);
        queryClient.setQueryData(popularServersKey, [{ host: 'popular.example', name: 'Popular', nsfw: true }]);
        const view = document.createElement('eb-settings-view') as any;
        view.settings = settings;
        view.software = 'piefed';
        document.body.appendChild(view);
        await settle();
        await settle();

        expect(shadowAll(view, '.server-row').length).to.equal(1);
        expect(shadow(view, '.active-mark')?.textContent).to.equal('Active');
        expect(shadowAll(view, '.popular-card').length).to.equal(1);
        view.remove();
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
        const view = document.createElement('eb-community-view') as any;
        view.instance = 'example.com';
        view.communityId = COMMUNITY_ID;
        document.body.appendChild(view);
        await settle();
        await settle();

        expect(shadow(view, '.community-banner')).to.exist;
        expect(shadow(view, '.community-icon img')).to.exist;
        view.remove();
    });
});
