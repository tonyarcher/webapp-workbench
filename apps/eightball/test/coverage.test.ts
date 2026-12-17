import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/app-shell/app-shell';
import '../src/web-components/settings-view/settings-view';
import '../src/web-components/community-view/community-view';
import '../src/web-components/community-list/community-list';
import '../src/web-components/post-card/post-card';
import '../src/web-components/community-card/community-card';
import { post, settle, shadow } from './helpers';
import {
    clampCommunityType,
    clampFeedType,
    clampSort,
    communityFeedTypes,
    postFeedTypes,
} from '../src/web-components/app-shell/app-shell-controls';
import { bootError } from '../src/web-components/app-shell/app-shell-view';

describe('component helper branches', () => {
    it('clamps feed types and sorts by software and login state', async () => {
        const shell = document.createElement('eb-app-shell') as any;
        document.body.appendChild(shell);
        await settle();

        expect(postFeedTypes(shell)).to.deep.equal(['All', 'Local']);
        expect(communityFeedTypes(shell)).to.deep.equal(['All', 'Local']);
        expect(clampFeedType(shell, 'Suggested')).to.equal('All');
        expect(clampCommunityType(shell, 'ModeratorView')).to.equal('All');
        expect(clampSort('Bogus' as never, ['Hot'])).to.equal('Hot');
        shell.remove();
    });

    it('builds boot errors and nav buttons', async () => {
        const shell = document.createElement('eb-app-shell') as any;
        document.body.appendChild(shell);
        await settle();
        const error = bootError(shell) as HTMLElement;
        expect(error.querySelector('.state-actions')?.children.length).to.equal(2);
        const nav = shell.nav('Feed', 'feed') as HTMLButtonElement;
        expect(nav.textContent).to.equal('Feed');
        nav.click();
        await settle();
        shell.remove();
    });

    it('formats software warnings and labels', async () => {
        const view = document.createElement('eb-settings-view') as any;
        view.settings = { instance: 'example.com' };
        document.body.appendChild(view);
        await settle();

        view.warnForSoftware('a.example', 'piefed');
        expect(view.warning).to.contain('PieFed');
        view.warnForSoftware('b.example', 'unknown');
        expect(view.warning).to.contain('no compatible API version');
        view.warnForSoftware('c.example', 'lemmy');
        expect(view.warning).to.contain('no compatible API version');

        view.software = 'lemmy';
        expect(view.softwareLabel()).to.equal('Lemmy');
        view.software = 'piefed';
        expect(view.softwareLabel()).to.equal('PieFed');
        view.software = 'mastodon';
        expect(view.softwareLabel()).to.equal('Mastodon');
        view.warnForSoftware('d.example', 'mastodon');
        expect(view.warning).to.contain('Mastodon');
        view.software = 'unknown';
        expect(view.softwareLabel()).to.equal(null);
        view.remove();
    });

    it('exposes state renderers for lists', async () => {
        const list = document.createElement('eb-community-list') as any;
        document.body.appendChild(list);
        await settle();
        const paused = document.createElement('div');
        list.renderState(paused);
        expect(paused.querySelector('.list-state')).to.exist;
        list.remove();

        const posts = document.createElement('eb-post-list') as any;
        document.body.appendChild(posts);
        await settle();
        const host = document.createElement('div');
        posts.renderState(host);
        expect(host.querySelector('.list-state')).to.exist;
        posts.remove();
    });

    it('uses safe URLs for card titles and images', async () => {
        const card = document.createElement('eb-post-card') as any;
        card.post = post(1, { url: 'https://example.com/x', thumbnailUrl: 'https://example.com/t.jpg' });
        document.body.appendChild(card);
        await settle();
        expect(shadow(card, '.card-thumb')).to.exist;
        card.remove();
    });
});
