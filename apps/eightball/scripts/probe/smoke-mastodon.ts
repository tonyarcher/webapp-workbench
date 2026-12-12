// Mastodon provider smoke (B2): timeline mapping (plain, boosted, media,
// poll, sensitive), cursor paging, and the LemmyPost projection shim.
// Run via `tsx scripts/smoke.ts`.
import { ApiError } from '../../src/services/lemmy';
import { toLemmyPostView } from '../../src/services/canonical/canonical-item';
import { fetchMastodonTimeline } from '../../src/services/mastodon';
import { fetchPostPage } from '../../src/query/query-fetch';
import { assert, assertRejects } from '../smoke-helpers';

const OK_STATUS = 200;
const PAGE_LIMIT = 2;
const EXPECTED_REPLIES = 3;

interface Seen {
    urls: string[];
}

function routedFetch(pages: Record<string, unknown[]>, seen: Seen): typeof fetch {
    const impl = async (input: unknown): Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }> => {
        const url = String(input);
        seen.urls.push(url);
        const parsed = new URL(url);
        const maxId = parsed.searchParams.get('max_id');
        const key = maxId ?? 'first';
        const body = pages[key] ?? [];
        return { ok: true, status: OK_STATUS, json: async () => body };
    };
    return impl as unknown as typeof fetch;
}

const INNER_STATUS = {
    id: '100',
    uri: 'https://mast.example/users/alice/statuses/100',
    url: 'https://mast.example/@alice/100',
    content: '<p>Original post</p>',
    created_at: '2026-03-01T00:00:00Z',
    visibility: 'public',
    sensitive: false,
    spoiler_text: '',
    language: 'en',
    replies_count: 3,
    favourites_count: 7,
    reblogs_count: 1,
    account: {
        id: '1',
        username: 'alice',
        acct: 'alice@mast.example',
        url: 'https://mast.example/@alice',
        display_name: 'Alice',
        avatar: 'https://img.example/alice.png',
    },
    media_attachments: [],
};

const BOOSTED_STATUS = {
    ...INNER_STATUS,
    id: '101',
    uri: 'https://mast.example/users/bob/statuses/101',
    content: '',
    reblog: INNER_STATUS,
    account: {
        id: '2',
        username: 'bob',
        acct: 'bob@mast.example',
        url: 'https://mast.example/@bob',
        display_name: 'Bob',
        avatar: 'https://img.example/bob.png',
    },
};

const MEDIA_STATUS = {
    ...INNER_STATUS,
    id: '102',
    uri: 'https://mast.example/users/alice/statuses/102',
    content: '<p>Look</p>',
    sensitive: true,
    visibility: 'unlisted',
    media_attachments: [
        { id: 'm1', type: 'image', url: 'https://img.example/cat.jpg', description: 'a cat' },
        { id: 'm2', type: 'video', url: 'https://vid.example/cat.mp4', description: null },
    ],
};

const POLL_STATUS = {
    ...INNER_STATUS,
    id: '103',
    uri: 'https://mast.example/users/alice/statuses/103',
    content: '<p>Vote</p>',
    poll: {
        id: 'p1',
        expires_at: '2026-03-02T00:00:00Z',
        multiple: false,
        own_votes: [],
        options: [
            { title: 'yes', votes_count: 2 },
            { title: 'no', votes_count: 5 },
        ],
    },
};

export async function runMastodonTests(): Promise<void> {
    const seen: Seen = { urls: [] };
    const pages: Record<string, unknown[]> = {
        first: [BOOSTED_STATUS, MEDIA_STATUS],
        '102': [POLL_STATUS],
    };
    const fetchImpl = routedFetch(pages, seen);

    const first = await fetchMastodonTimeline(
        { instance: 'mast.example', kind: 'home', limit: PAGE_LIMIT, auth: 'token-1' },
        fetchImpl,
    );
    assert(first.items.length === 2, 'home page maps both statuses');
    assert(first.items[0]?.canonicalId === INNER_STATUS.uri, 'boost unwraps to the original status');
    assert(first.items[0]?.extras['boostedBy'] === 'bob@mast.example', 'booster named in extras');
    assert(first.items[0]?.author.address === 'alice@mast.example', 'author is the original author acct');
    assert(first.items[1]?.sensitive === true, 'sensitive flag carried to the core');
    assert(first.items[1]?.visibility === 'unlisted', 'visibility carried to the core');
    assert(first.items[1]?.media[0]?.altText === 'a cat', 'attachment alt text carried');
    assert(first.items[1]?.media[1]?.kind === 'video', 'video attachment mapped');
    assert(first.nextMaxId === '102', 'next cursor is the last raw status id');
    assert(seen.urls[0]?.includes('/api/v1/timelines/home') === true, 'home kind hits the home timeline path');

    const second = await fetchMastodonTimeline(
        {
            instance: 'mast.example',
            kind: 'home',
            limit: PAGE_LIMIT,
            maxId: first.nextMaxId ?? null,
            auth: 'token-1',
        },
        fetchImpl,
    );
    assert(second.items.length === 1, 'second page maps the poll status');
    assert(second.items[0]?.media[0]?.kind === 'poll', 'poll becomes a poll media ref');
    assert(second.nextMaxId === null, 'short page ends the cursor chain');
    const allIds = [...first.items, ...second.items].map((item) => item.canonicalId);
    assert(new Set(allIds).size === allIds.length, 'cursor paging never repeats an item');

    // Projection shim: canonical items render as LemmyPost views until S1b.
    const view = toLemmyPostView(first.items[1]!);
    assert(view.creatorName === 'alice', 'projected creator name');
    assert(view.creatorDisplayName === 'Alice', 'projected display name');
    assert(view.nsfw === true, 'projected nsfw from sensitive');
    assert(view.imageUrls.includes('https://img.example/cat.jpg'), 'projected image urls');
    assert(view.videoUrl === 'https://vid.example/cat.mp4', 'projected video url');
    assert(view.comments === EXPECTED_REPLIES, 'projected comment count from replies');
    assert(view.postType === 'Image', 'projected post type from media');

    // Query wiring: local public timeline through fetchPostPage.
    const originalFetch = globalThis.fetch;
    const querySeen: Seen = { urls: [] };
    globalThis.fetch = routedFetch({ first: [INNER_STATUS] }, querySeen);
    try {
        const page = await fetchPostPage(
            {
                instance: 'mast.example',
                feedType: 'Local',
                sort: 'Hot',
                software: 'mastodon',
                nsfwFilter: 'Include',
                auth: '',
            },
            1,
        );
        assert(page.posts.length === 1, 'mastodon query page projects posts');
        assert(page.posts[0]?.creatorName === 'alice', 'query page carries the author');
        assert(querySeen.urls[0]?.includes('/api/v1/timelines/public') === true, 'Local maps to the public timeline');
        assert(querySeen.urls[0]?.includes('local=true') === true, 'Local sets local=true');
        assert(page.nextCursor === null, 'short mastodon page ends pagination');
    } finally {
        globalThis.fetch = originalFetch;
    }

    // Home without a token fails honestly instead of hitting the network.
    await assertRejects(
        () =>
            fetchPostPage(
                {
                    instance: 'mast.example',
                    feedType: 'Subscribed',
                    sort: 'Hot',
                    software: 'mastodon',
                    nsfwFilter: 'Include',
                    auth: '',
                },
                1,
            ),
        (e) => e instanceof ApiError && e.message.includes('sign-in'),
        'anonymous home timeline explains sign-in is required',
    );

    console.log('smoke-mastodon.ts: all assertions passed');
}
