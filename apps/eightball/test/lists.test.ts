import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/post-list/post-list';
import '../src/web-components/community-list/community-list';
import { queryClient } from '../src/query/query-client';
import { InfiniteQueryController } from '../src/query/query';
import { communityPostsKey, communitiesKey, postsKey } from '../src/query/query-keys';
import { community, post, settle, shadow, shadowAll } from './helpers';

const MAX_RENDER_ATTEMPTS = 20;
const COMMUNITY_ID = 7;
const POLL_INTERVAL_MS = 25;
const RENDER_WAIT_MS = 30;
const CALLS_AFTER_AUTO_LIMIT = 4;
const CALLS_AFTER_FORCED_FETCH = 5;

function seedPosts(): void {
    // Fresh dataUpdatedAt keeps the seeded page inside staleTime (30s), so the
    // controller's mount fetch becomes a serve-from-cache instead of a network
    // refetch that fails offline and flips the list to its error state.
    queryClient.setQueryData(
        postsKey('example.com', 'All', 'Hot', 'Include', 'lemmy', ''),
        {
            pages: [{ items: [post(1), post(2)], page: 1 }],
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

describe('eb-post-list', () => {
    it('renders pending skeletons before query data arrives', async () => {
        const list = document.createElement('eb-post-list') as any;
        document.body.appendChild(list);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(shadowAll(list, '.skeleton-row').length).to.be.greaterThan(0);
        list.remove();
    });

    it('patches card data when a refetch returns changed posts at the same positions', async () => {
        seedPosts();
        const list = document.createElement('eb-post-list') as any;
        list.instance = 'example.com';
        list.feedType = 'All';
        list.sort = 'Hot';
        list.software = 'lemmy';
        list.nsfwFilter = 'Include';
        document.body.appendChild(list);
        await settle();
        await settle();

        const card = shadow(list, 'eb-post-card') as HTMLElement & { post?: { title: string } };
        expect(card?.post?.title).to.equal('Post 1');

        const changed = post(1, { name: 'Updated title' });
        queryClient.setQueryData(postsKey('example.com', 'All', 'Hot', 'Include', 'lemmy', ''), {
            pages: [{ items: [changed, post(2)], page: 1 }],
            pageParams: [undefined],
        });
        await settle();
        await settle();
        expect(shadow(list, 'eb-post-card')).to.equal(card);
        expect(card?.post?.title).to.equal('Updated title');
        seedPosts();
        await settle();
        list.remove();
    });

    it('renders seeded posts through the virtual list', async () => {
        seedPosts();
        const list = document.createElement('eb-post-list') as any;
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
        expect(shadowAll(list, 'eb-post-card').length).to.be.greaterThan(0);
        expect(shadow(list, '.list-more')).to.exist;
        list.remove();
    });

    it('renders the empty state for an empty community feed and resets on param change', async () => {
        const list = document.createElement('eb-post-list') as any;
        list.instance = 'example.com';
        list.feedType = 'All';
        list.sort = 'Hot';
        list.software = 'lemmy';
        list.nsfwFilter = 'Include';
        list.communityId = COMMUNITY_ID;
        queryClient.setQueryData(
            communityPostsKey('example.com', COMMUNITY_ID, 'Hot', 'Include', 'lemmy', ''),
            { pages: [{ items: [], page: 1, rawCount: 0 }], pageParams: [1] },
            { updatedAt: Date.now() },
        );
        document.body.appendChild(list);
        await settle();
        await settle();
        expect(shadow(list, '.list-state')?.textContent).to.contain('Nothing here yet');

        queryClient.setQueryData(
            communityPostsKey('example.com', COMMUNITY_ID, 'Hot', 'Include', 'lemmy', ''),
            {
                pages: [{ items: [post(1), post(2)], page: 1, rawCount: 0 }],
                pageParams: [1],
            },
            { updatedAt: Date.now() },
        );
        await settle();
        expect(shadowAll(list, 'eb-post-card').length).to.equal(2);
        expect(shadow(list, '.end-hint')?.textContent).to.contain('caught up');

        queryClient.setQueryData(
            communityPostsKey('example.com', COMMUNITY_ID, 'Hot', 'Include', 'lemmy', ''),
            {
                pages: [{ items: [post(1)], page: 1, rawCount: 0 }],
                pageParams: [1],
            },
            { updatedAt: Date.now() },
        );
        await settle();
        expect(shadowAll(list, 'eb-post-card').length).to.equal(1);

        list.sort = 'New';
        await settle();
        list.remove();
        queryClient.removeQueries({
            predicate: (query) => query.queryKey[0] === 'communityPosts',
        });
    });
});

describe('eb-community-list', () => {
    it('renders the search box and seeded community cards', async () => {
        seedCommunities();
        const list = document.createElement('eb-community-list') as any;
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
        expect(shadowAll(list, 'eb-community-card').length).to.be.greaterThan(0);
        list.remove();
    });
});

describe('InfiniteQueryController paging brake', () => {
    it('stops auto-fetching after three pages until forced', async () => {
        let calls = 0;
        const key = ['brake-test'];
        queryClient.removeQueries({ queryKey: key });
        const host = { addController: () => {}, requestUpdate: () => {} };
        const controller = new InfiniteQueryController<any, Error, number>(host as any, () => ({
            queryKey: key,
            initialPageParam: 1,
            queryFn: async ({ pageParam }: any) => {
                calls++;
                return { page: pageParam as number };
            },
            getNextPageParam: (last: any) => (last.page as number) + 1,
        }));
        controller.hostConnected();
        await settle();
        await settle();
        expect(calls).to.equal(1);
        controller.fetchNextPage();
        await settle();
        controller.fetchNextPage();
        await settle();
        controller.fetchNextPage();
        await settle();
        expect(calls).to.equal(CALLS_AFTER_AUTO_LIMIT);
        expect(controller.reachedAutoLimit).to.equal(true);
        controller.fetchNextPage();
        await settle();
        expect(calls).to.equal(CALLS_AFTER_AUTO_LIMIT);
        controller.fetchNextPage(true);
        await settle();
        expect(calls).to.equal(CALLS_AFTER_FORCED_FETCH);
        expect(controller.reachedAutoLimit).to.equal(true);
        queryClient.removeQueries({ queryKey: key });
    });
});
