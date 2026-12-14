// Client helper smoke: server registry, NSFW filter, formatting, router,
// URL safety, and post-sort lists.
import { fetchRegistryPopular, mergePopular, parseRegistryCsv, POPULAR_SERVERS } from '../src/services/registry';
import { clientFilterPosts } from '../src/query/query';
import { compactNumber, timeAgo } from '../src/services/format';
import { safeUrl } from '../src/services/url';
import { parseView, viewToPath } from '../src/router';
import {
    capabilityFor,
    capabilityMatrix,
    CAPABILITY_VERBS,
    softwareDisplayName,
} from '../src/services/canonical/capabilities';
import { fromLemmyPost, fromMastodonStatus } from '../src/services/canonical/canonical-item';
import { POST_SORTS, PIEFED_POST_SORTS, postSortsFor } from '../src/types';
import type { MastodonStatusWire } from '../src/types';
import { assert, makePost } from './smoke-helpers';

const EXPECTED_REGISTRY_ROWS = 3;
const EXPECTED_INCLUDE_COUNT = 5;
const EXPECTED_EXCLUDE_COUNT = 3;
const COMPACT_K_INPUT = 1234;
const COMPACT_M_INPUT = 3400000;
const COMPACT_PLAIN_INPUT = 42;
const EXPECTED_COMMUNITY_ID = 123;
const EXPECTED_PIEFED_SORT_COUNT = 16;

// ---- popular server registry ----

export async function runRegistryTests(): Promise<void> {
    const csv = [
        'Instance,NU,NC,Fed,Adult,↓V,Users,BI,BB,UT,MO,Version',
        '[Lemmy.World](https://lemmy.world),Yes,Yes,Yes,Yes,Yes,18459,172,1,99%,12,0.19.3',
        '[Small](https://small.example),Yes,Yes,Yes,Yes,Yes,5,1,0,100%,3,0.19.3',
        '[NSFW Place](https://lemmynsfw.com),Yes,Yes,Yes,Yes,No,3577,177,26,99%,12,0.19.3',
        'malformed line without a markdown link',
        '[NoUsers](https://nousers.example),Yes,Yes,Yes,Yes,Yes,?,1,0,100%,3,0.19.3',
        '',
    ].join('\n');
    const parsed = parseRegistryCsv(csv);
    assert(parsed.length === EXPECTED_REGISTRY_ROWS, 'registry parse skips malformed and empty rows');
    assert(parsed[0]!.host === 'lemmy.world' && parsed[0]!.name === 'Lemmy.World', 'registry sorts by monthly users');
    assert(parsed[1]!.host === 'lemmynsfw.com' && parsed[1]!.nsfw === true, 'registry tags known NSFW hosts');
    assert(parsed[2]!.host === 'small.example', 'registry keeps smaller instances after the top');
    assert(!parsed.some((s) => s.host === 'nousers.example'), 'registry drops rows with invalid user counts');

    const failedRegistry = await fetchRegistryPopular((async () => {
        throw new TypeError('network down');
    }) as typeof fetch);
    assert(failedRegistry.length === 0, 'registry network failure yields an empty list');
    const nonOkRegistry = await fetchRegistryPopular(
        (async () => new Response('boom', { status: 500 })) as typeof fetch,
    );
    assert(nonOkRegistry.length === 0, 'registry non-ok response yields an empty list');

    const merged = mergePopular(POPULAR_SERVERS, [
        { host: 'lemmy.world', name: 'Lemmy.World', nsfw: false },
        { host: 'brand.new', name: 'Brand New', nsfw: false },
    ]);
    assert(merged[0]!.host === 'lemmy.world', 'registry entries rank before bundled duplicates');
    assert(merged.length === POPULAR_SERVERS.length + 1, 'merge dedupes overlapping hosts');
    assert(
        merged.some((s) => s.host === 'brand.new'),
        'merge keeps registry-only hosts',
    );
    assert(
        POPULAR_SERVERS.some((s) => s.host === 'lemmynsfw.com' && s.nsfw),
        'bundled list flags NSFW instances',
    );
    assert(
        POPULAR_SERVERS.some((s) => s.host === 'piefed.social'),
        'bundled list covers PieFed',
    );
}

// ---- NSFW client-side filter ----

export function runNsfwFilterTests(): void {
    const nsfwPost = fromLemmyPost(makePost({ nsfw: true }), 'lemmy', 'lemmy.ml');
    const sfwPost = fromLemmyPost(makePost({ nsfw: false }), 'lemmy', 'lemmy.ml');
    const mixed = [sfwPost, nsfwPost, sfwPost, nsfwPost, sfwPost];

    assert(clientFilterPosts(mixed, 'Include').length === EXPECTED_INCLUDE_COUNT, 'Include returns all');
    assert(clientFilterPosts(mixed, 'Exclude').length === EXPECTED_EXCLUDE_COUNT, 'Exclude removes NSFW');
    assert(
        clientFilterPosts(mixed, 'Exclude').every((p) => !p.sensitive),
        'Exclude only has SFW',
    );
    assert(clientFilterPosts(mixed, 'Only').length === 2, 'Only keeps NSFW');
    assert(
        clientFilterPosts(mixed, 'Only').every((p) => p.sensitive),
        'Only has NSFW',
    );
    assert(clientFilterPosts([], 'Only').length === 0, 'filter handles empty');
}

// ---- format ----

export function runFormatTests(): void {
    const now = Date.parse('2026-01-02T00:00:00Z');
    assert(timeAgo('2026-01-01T00:00:00Z', now) === '1d', 'timeAgo days');
    assert(timeAgo('2026-01-01T23:00:00Z', now) === '1h', 'timeAgo hours');
    assert(timeAgo('2026-01-01T23:59:00Z', now) === '1m', 'timeAgo minutes');
    assert(timeAgo('2026-01-01T23:59:58Z', now) === 'just now', 'timeAgo seconds');
    assert(timeAgo('2027-01-01T00:00:00Z', now) === '', 'future timestamps render empty');
    assert(compactNumber(COMPACT_K_INPUT) === '1.2K', 'compact K');
    assert(compactNumber(COMPACT_M_INPUT) === '3.4M', 'compact M');
    assert(compactNumber(COMPACT_PLAIN_INPUT) === '42', 'compact plain');
}

// ---- router ----

export function runRouterTests(): void {
    assert(parseView('/').kind === 'feed', 'root parses to feed');
    assert(parseView('').kind === 'feed', 'empty path parses to feed');
    assert(parseView('/communities').kind === 'communities', 'communities view');
    const comm = parseView('/community/123');
    assert(comm.kind === 'community' && comm.communityId === EXPECTED_COMMUNITY_ID, 'community view with id');
    assert(parseView('/community/abc').kind === 'communities', 'bad community id falls back');
    assert(parseView('/settings').kind === 'settings', 'settings view');
    assert(viewToPath(parseView('/community/5')) === '/community/5', 'view roundtrip');
    assert(viewToPath({ kind: 'feed' }) === '/', 'feed path');
}

// ---- url safety ----

export function runUrlSafetyTests(): void {
    assert(safeUrl('https://example.com/post/1') === 'https://example.com/post/1', 'https url passes');
    assert(safeUrl('http://example.com/x') === 'http://example.com/x', 'http url passes');
    assert(safeUrl('javascript:alert(1)') === null, 'javascript url rejected');
    assert(safeUrl('data:text/html,<script>') === null, 'data url rejected');
    assert(safeUrl('vbscript:msgbox(1)') === null, 'vbscript url rejected');
    assert(safeUrl('not a url') === null, 'unparseable url rejected');
    assert(safeUrl(null) === null, 'null url rejected');
}

// ---- sorts ----

export function runSortsTests(): void {
    for (const sort of ['Active', 'Hot', 'New', 'TopDay', 'TopAll', 'Controversial', 'Scaled']) {
        assert(POST_SORTS.includes(sort as never), `sort ${sort} covered`);
    }
    assert(PIEFED_POST_SORTS.length === EXPECTED_PIEFED_SORT_COUNT, 'piefed post sorts are a curated subset');
    assert(
        postSortsFor('piefed').includes('TopAll') && !postSortsFor('piefed').includes('Controversial'),
        'piefed sort filtering',
    );
    assert(postSortsFor('lemmy').length === POST_SORTS.length, 'lemmy keeps full sort list');
}
// ---- capability matrix (S2) ----

const EXPECTED_VERB_COUNT = 16;

export function runCapabilityMatrixTests(): void {
    assert(CAPABILITY_VERBS.length === EXPECTED_VERB_COUNT, 'matrix covers every verb row');
    const expectedSupported: Record<string, string[]> = {
        lemmy: [
            'vote-up',
            'vote-down',
            'save',
            'reply',
            'edit',
            'delete',
            'report',
            'block',
            'subscribe',
            'media-upload',
        ],
        piefed: ['vote-up', 'vote-down', 'save', 'reply', 'report', 'block', 'subscribe'],
        mastodon: [
            'favourite',
            'boost',
            'bookmark',
            'reply',
            'edit',
            'delete',
            'report',
            'block',
            'mute',
            'follow',
            'poll-vote',
            'media-upload',
        ],
        unknown: [],
    };
    for (const [software, supported] of Object.entries(expectedSupported)) {
        const matrix = capabilityMatrix(software as never);
        for (const verb of CAPABILITY_VERBS) {
            const state = matrix[verb];
            assert(state !== undefined, `${software}/${verb} has a matrix state`);
            assert(
                state.supported === supported.includes(verb),
                `${software}/${verb} supported=${supported.includes(verb)}`,
            );
            assert(
                state.supported || (state.reason !== null && state.reason.length > 0),
                `${software}/${verb} unsupported carries a reason`,
            );
            assert(!state.supported || state.reason === null, `${software}/${verb} supported carries no reason`);
            assert(
                capabilityFor(software as never, verb).supported === state.supported,
                `${software}/${verb} capabilityFor agrees with the matrix`,
            );
        }
    }
    const mastodonVote = capabilityFor('mastodon', 'vote-down');
    assert(mastodonVote.reason?.includes('no voting') === true, 'mastodon vote-down reason explains the gap');
    const lemmyFavourite = capabilityFor('lemmy', 'favourite');
    assert(lemmyFavourite.reason?.includes('votes') === true, 'lemmy favourite reason points at votes');
    assert(capabilityFor('unknown', 'reply').supported === false, 'unknown software supports no verbs');
    assert(softwareDisplayName('mastodon') === 'Mastodon', 'mastodon display name');
    assert(softwareDisplayName('lemmy') === 'Lemmy', 'lemmy display name');
    assert(softwareDisplayName('unknown') === 'Unknown', 'unknown display name without capabilities');
    assert(
        softwareDisplayName('unknown', { softwareName: 'sharkey' } as never) === 'sharkey',
        'capabilities name wins for unknown software',
    );
}
// ---- canonical item model (S1) ----

const CANONICAL_LEMMY_CORE_KEYS = [
    'postUrl',
    'creatorActorId',
    'creatorName',
    'creatorDisplayName',
    'creatorAvatar',
    'published',
    'name',
    'body',
    'nsfw',
    'communityActorId',
    'communityName',
    'communityTitle',
    'communityIcon',
    'upvotes',
    'downvotes',
    'comments',
    'imageUrls',
    'videoUrl',
    'linkUrl',
    'url',
    'postType',
];

const CANONICAL_POST_ID = 42;
const CANONICAL_SCORE = 17;
const CANONICAL_UPVOTES = 20;
const CANONICAL_DOWNVOTES = 3;
const CANONICAL_REPLIES = 5;
const MASTODON_FAVOURITES = 9;
const MASTODON_BOOSTS = 2;
export function runCanonicalItemTests(): void {
    const post = makePost({
        id: CANONICAL_POST_ID,
        name: 'Canonical title',
        body: 'Body **text**',
        url: 'https://example.com/story',
        thumbnailUrl: 'https://img.example/thumb.jpg',
        nsfw: true,
        pinnedCommunity: true,
        published: '2026-01-02T03:04:05Z',
        communityId: 7,
        communityName: 'pics',
        communityActorId: 'https://lemmy.example/c/pics',
        communityTitle: 'Pics',
        communityIcon: 'https://img.example/c.png',
        creatorActorId: 'https://lemmy.example/u/alice',
        creatorName: 'alice',
        creatorDisplayName: 'Alice A',
        creatorAvatar: 'https://img.example/a.png',
        score: CANONICAL_SCORE,
        upvotes: CANONICAL_UPVOTES,
        downvotes: CANONICAL_DOWNVOTES,
        comments: CANONICAL_REPLIES,
        myVote: 1,
        postUrl: 'https://lemmy.example/post/42',
        postType: 'Link',
        imageUrls: [],
        videoUrl: null,
        linkUrl: 'https://example.com/story',
    });
    const item = fromLemmyPost(post, 'lemmy', 'lemmy.example');
    assert(item.canonicalId === 'https://lemmy.example/post/42', 'canonical id is the ap_id');
    assert(item.canonicalUrl === 'https://lemmy.example/post/42', 'canonical url is the ap_id');
    assert(item.software === 'lemmy' && item.instanceHost === 'lemmy.example', 'software and host recorded');
    assert(item.author.address === 'https://lemmy.example/u/alice', 'author address carried');
    assert(item.author.displayName === 'Alice A', 'author display name carried');
    assert(item.group?.name === 'pics' && item.group?.title === 'Pics', 'community becomes the group');
    assert(item.title === 'Canonical title' && item.bodyText === 'Body **text**', 'title and body carried');
    assert(item.sensitive === true, 'nsfw maps to sensitive');
    assert(
        item.counts.upvotes === CANONICAL_UPVOTES && item.counts.downvotes === CANONICAL_DOWNVOTES,
        'vote counts carried',
    );
    assert(item.counts.favourites === null && item.counts.boosts === null, 'mastodon-only counts stay null on lemmy');
    assert(item.counts.replies === CANONICAL_REPLIES, 'comment count becomes replies');
    assert(item.media.length === 1 && item.media[0]?.kind === 'link', 'link post becomes a link media ref');
    assert(
        item.extras['id'] === CANONICAL_POST_ID &&
            item.extras['score'] === CANONICAL_SCORE &&
            item.extras['myVote'] === 1,
        'lemmy-specific fields preserved in extras',
    );
    assert(item.extras['pinnedCommunity'] === true, 'pin state preserved in extras');
    for (const key of Object.keys(post)) {
        assert(
            CANONICAL_LEMMY_CORE_KEYS.includes(key) || key in item.extras,
            `lemmy field ${key} is classified core or extras`,
        );
    }
    for (const key of Object.keys(item.extras)) {
        assert(!CANONICAL_LEMMY_CORE_KEYS.includes(key), `core lemmy field ${key} does not leak into extras`);
    }

    const imagePost = makePost({
        postType: 'Image',
        url: 'https://img.example/big.jpg',
        imageUrls: ['https://img.example/big.jpg'],
    });
    const imageItem = fromLemmyPost(imagePost, 'piefed', 'piefed.example');
    assert(imageItem.software === 'piefed', 'piefed adapter records its software');
    assert(imageItem.media[0]?.kind === 'image', 'image post becomes an image media ref');
    assert(imageItem.media[0]?.urls[0] === 'https://img.example/big.jpg', 'image urls carried into the ref');

    const status = {
        id: '99',
        uri: 'https://mast.example/users/bob/statuses/99',
        url: 'https://mast.example/@bob/99',
        content: '<p>Hello <b>mastodon</b></p>',
        created_at: '2026-02-03T04:05:06Z',
        edited_at: '2026-02-03T05:00:00Z',
        visibility: 'public',
        sensitive: false,
        spoiler_text: '',
        language: 'en',
        replies_count: 4,
        favourites_count: MASTODON_FAVOURITES,
        reblogs_count: MASTODON_BOOSTS,
        favourited: true,
        account: {
            id: '7',
            username: 'bob',
            acct: 'bob@mast.example',
            url: 'https://mast.example/@bob',
            display_name: 'Bob B',
            avatar: 'https://img.example/bob.png',
        },
        media_attachments: [{ id: '1', type: 'image', url: 'https://img.example/m.jpg', description: 'a cat' }],
        poll: {
            id: '5',
            expires_at: '2026-02-04T05:00:00Z',
            multiple: false,
            own_votes: [1],
            options: [
                { title: 'yes', votes_count: 3 },
                { title: 'no', votes_count: 1 },
            ],
        },
        some_future_field: 'keep-me',
    } as unknown as MastodonStatusWire;
    const mastodonItem = fromMastodonStatus(status, 'mast.example');
    assert(mastodonItem.canonicalId === 'https://mast.example/users/bob/statuses/99', 'mastodon canonical id is uri');
    assert(mastodonItem.software === 'mastodon', 'mastodon software recorded');
    assert(mastodonItem.author.address === 'bob@mast.example', 'mastodon acct is the author address');
    assert(mastodonItem.bodyHtml?.includes('<b>mastodon</b>') === true, 'mastodon html body preserved');
    assert(mastodonItem.bodyText === 'Hello mastodon', 'mastodon plain-text projection stripped');
    assert(mastodonItem.visibility === 'public', 'mastodon visibility carried');
    assert(mastodonItem.editedAt === '2026-02-03T05:00:00Z', 'edited-at carried');
    assert(
        mastodonItem.counts.favourites === MASTODON_FAVOURITES && mastodonItem.counts.boosts === MASTODON_BOOSTS,
        'mastodon counts carried',
    );
    assert(mastodonItem.counts.upvotes === null, 'lemmy-only counts stay null on mastodon');
    assert(
        mastodonItem.media.some((ref) => ref.kind === 'image' && ref.altText === 'a cat'),
        'attachment becomes image ref with alt text',
    );
    const pollRef = mastodonItem.media.find((ref) => ref.kind === 'poll');
    assert(
        pollRef?.poll?.options[0]?.title === 'yes' && pollRef?.poll?.votedIndices[0] === 1,
        'poll carried into a poll ref',
    );
    assert(
        mastodonItem.extras['some_future_field'] === 'keep-me',
        'unknown mastodon fields survive lossless in extras',
    );
    assert(mastodonItem.extras['favourited'] === true, 'unmapped mastodon fields land in extras');
    assert(!('content' in mastodonItem.extras), 'core mastodon fields do not leak into extras');
    assert('account' in mastodonItem.extras, 'raw nested mastodon objects preserved in extras');

    const imageOnlyPost = makePost({
        postType: 'Image',
        url: 'https://img.example/only.jpg',
        imageUrls: [],
        thumbnailUrl: null,
    });
    const imageOnlyItem = fromLemmyPost(imageOnlyPost, 'lemmy', 'lemmy.example');
    assert(
        imageOnlyItem.media[0]?.kind === 'image' && imageOnlyItem.media[0]?.url === 'https://img.example/only.jpg',
        'image url alone becomes the image ref',
    );
    assert(imageOnlyItem.linkUrl === null, 'image posts carry no core linkUrl');

    const videoPost = makePost({
        postType: 'Video',
        url: 'https://vid.example/v.mp4',
        videoUrl: 'https://vid.example/v.mp4',
        thumbnailUrl: 'https://img.example/v.jpg',
    });
    const videoItem = fromLemmyPost(videoPost, 'lemmy', 'lemmy.example');
    assert(videoItem.media[0]?.kind === 'video', 'video post becomes a video media ref');
    assert(videoItem.extras['thumbnailUrl'] === 'https://img.example/v.jpg', 'unused thumbnail preserved in extras');
    assert(videoItem.linkUrl === null, 'video posts carry no core linkUrl');

    const { replies_count: _omitted, ...statusWithoutReplies } = status;
    const variant: MastodonStatusWire = {
        ...statusWithoutReplies,
        content: '<p>Alpha</p><p>Beta &#8212; gamma</p>',
        poll: {
            expires_at: null,
            multiple: true,
            own_votes: [0, 1],
            options: [
                { title: 'yes', votes_count: 3 },
                { title: 'no', votes_count: 1 },
            ],
        },
    };
    const variantItem = fromMastodonStatus(variant, 'mast.example');
    assert(variantItem.bodyText === 'Alpha Beta — gamma', 'block spacing and numeric entities decode');
    const entityScriptItem = fromMastodonStatus(
        { ...variant, content: '<p>Safe &lt;script&gt;alert(1)&lt;/script&gt; text</p>' },
        'mast.example',
    );
    assert(
        entityScriptItem.bodyText === 'Safe <script>alert(1)</script> text',
        'entity-encoded angle brackets never re-form markup in the projection',
    );
    const quotedItem = fromMastodonStatus({ ...variant, content: '<p title="a > b">Quoted</p>' }, 'mast.example');
    assert(quotedItem.bodyText === 'Quoted', 'quoted attribute > does not leak tag tail as text');
    const doubleEncodedItem = fromMastodonStatus(
        { ...variant, content: '<p>Fish &amp;lt; Chips &#60;3</p>' },
        'mast.example',
    );
    assert(
        doubleEncodedItem.bodyText === `Fish &lt; Chips ${String.fromCharCode(60)}3`,
        'double-encoded entities decode once; numeric brackets decode literally',
    );
    assert(variantItem.counts.replies === null, 'missing replies_count stays null, not zero');
    const variantPoll = variantItem.media.find((ref) => ref.kind === 'poll');
    assert(
        variantPoll?.poll?.votedIndices.length === 2 && variantPoll.poll.votedIndices[1] === 1,
        'multi-choice poll keeps every voted index',
    );
    assert('media_attachments' in mastodonItem.extras, 'raw media attachments preserved in extras');
    assert('poll' in mastodonItem.extras, 'raw poll preserved in extras');

    const thumbPost = makePost({
        postType: 'Image',
        url: 'https://img.example/only.jpg',
        imageUrls: [],
        thumbnailUrl: 'https://img.example/thumb.jpg',
    });
    const thumbItem = fromLemmyPost(thumbPost, 'lemmy', 'lemmy.example');
    assert(thumbItem.media[0]?.url === 'https://img.example/only.jpg', 'post url wins over a different thumbnail');
    assert(
        thumbItem.extras['thumbnailUrl'] === 'https://img.example/thumb.jpg',
        'unselected thumbnail preserved in extras',
    );

    const carriedPost = makePost({
        postType: 'Image',
        url: 'https://example.com/page',
        imageUrls: ['https://img.example/carried.jpg'],
        thumbnailUrl: null,
    });
    const carriedItem = fromLemmyPost(carriedPost, 'lemmy', 'lemmy.example');
    assert(
        carriedItem.media[0]?.kind === 'image' && carriedItem.media[0]?.urls[0] === 'https://img.example/carried.jpg',
        'image carried only in imageUrls still becomes the image ref',
    );
}
