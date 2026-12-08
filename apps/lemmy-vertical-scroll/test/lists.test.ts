import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/post-list/post-list';
import '../src/web-components/community-list/community-list';
import { queryClient } from '../src/query/query-client';
import { communitiesKey, postsKey } from '../src/query/query-keys';
import { community, post, settle, shadow, shadowAll } from './helpers';

const MAX_RENDER_ATTEMPTS = 20;
const POLL_INTERVAL_MS = 25;
const RENDER_WAIT_MS = 30;

function seedPosts(): void {
    // Fresh dataUpdatedAt keeps the seeded page inside staleTime (30s), so the
    // controller's mount fetch becomes a serve-from-cache instead of a network
    // refetch that fails offline and flips the list to its error state.
    queryClient.setQueryData(
        postsKey('example.com', 'All', 'Hot', 'Include', 'lemmy', ''),
        {
            pages: [{ posts: [post(1), post(2)], page: 1 }],
            pageParams: [undefined],
        },
        { updatedAt: Date.now() },
    );
}

function seedCommunities(): void {
    queryClient.setQueryData(
        communitiesKey('example.com', 'All', 'Hot', '', 'Include', 'lemmy', ''),
        {
            pages: [{ communities: [community(1)], page: 1 }],
            pageParams: [undefined],
        },
        { updatedAt: Date.now() },
    );
}

describe('lvs-post-list', () => {
    it('renders pending skeletons before query data arrives', async () => {
        const list = document.createElement('lvs-post-list') as any;
        document.body.appendChild(list);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(shadowAll(list, '.skeleton-row').length).to.be.greaterThan(0);
        list.remove();
    });

    it('patches card data when a refetch returns changed posts at the same positions', async () => {
        seedPosts();
        const list = document.createElement('lvs-post-list') as any;
        list.instance = 'example.com';
        list.feedType = 'All';
        list.sort = 'Hot';
        list.software = 'lemmy';
        list.nsfwFilter = 'Include';
        document.body.appendChild(list);
        await settle();
        await settle();

        const card = shadow(list, 'lvs-post-card') as HTMLElement & { post?: { name: string } };
        expect(card?.post?.name).to.equal('Post 1');

        const changed = post(1, { name: 'Updated title' });
        queryClient.setQueryData(postsKey('example.com', 'All', 'Hot', 'Include', 'lemmy', ''), {
            pages: [{ posts: [changed, post(2)], page: 1 }],
            pageParams: [undefined],
        });
        await settle();
        await settle();
        expect(shadow(list, 'lvs-post-card')).to.equal(card);
        expect(card?.post?.name).to.equal('Updated title');
        seedPosts();
        await settle();
        list.remove();
    });

    it('renders seeded posts through the virtual list', async () => {
        seedPosts();
        const list = document.createElement('lvs-post-list') as any;
        list.instance = 'example.com';
        list.feedType = 'All';
        list.sort = 'Hot';
        list.software = 'lemmy';
        list.nsfwFilter = 'Include';
        document.body.appendChild(list);
        for (let attempt = 0; attempt < MAX_RENDER_ATTEMPTS && !shadow(list, '.list-scroller'); attempt++) {
            await new Promise<void>((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
            await settle();
        }

        expect(shadow(list, '.list-scroller')).to.exist;
        expect(shadowAll(list, 'lvs-post-card').length).to.be.greaterThan(0);
        expect(shadow(list, '.list-more')).to.exist;
        list.remove();
    });
});

describe('lvs-community-list', () => {
    it('renders the search box and seeded community cards', async () => {
        seedCommunities();
        const list = document.createElement('lvs-community-list') as any;
        list.instance = 'example.com';
        list.type = 'All';
        list.sort = 'Hot';
        list.software = 'lemmy';
        list.nsfwFilter = 'Include';
        document.body.appendChild(list);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => setTimeout(resolve, RENDER_WAIT_MS));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        expect(shadow(list, '.search-input')?.getAttribute('placeholder')).to.equal('Search communities');
        expect(shadowAll(list, 'lvs-community-card').length).to.be.greaterThan(0);
        list.remove();
    });
});
