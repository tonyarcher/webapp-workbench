import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/post-card/post-card';
import '../src/web-components/community-card/community-card';
import { compactNumber, timeAgo } from '../src/services/format';
import { safeUrl } from '../src/services/url';
import { toScrollItem } from '../src/services/scroll-item';
import { fromMastodonStatus } from '../src/services/canonical/canonical-item';
import { community, post, shadow, shadowAll } from './helpers';

const BELOW_K_INPUT = 999;
const COMPACT_K_INPUT = 1234;
const COMPACT_NEGATIVE_K_INPUT = 2500;
const COMPACT_M_INPUT = 3_400_000;
const EXPECTED_UPVOTE_COUNT = 1300;
const EXPECTED_STAT_COUNT = 3;
const VIDEO_POST_ID = 3;
const LINK_POST_ID = 4;

describe('lemmy pure helpers', () => {
    it('formats relative times and compact counts', () => {
        const now = Date.parse('2026-11-29T12:00:00Z');
        expect(timeAgo('2026-11-29T11:59:30Z', now)).to.equal('just now');
        expect(timeAgo('2026-11-29T11:58:00Z', now)).to.equal('2m');
        expect(timeAgo('2026-11-29T09:00:00Z', now)).to.equal('3h');
        expect(timeAgo('2026-11-27T12:00:00Z', now)).to.equal('2d');
        expect(timeAgo('2026-11-01T12:00:00Z', now)).to.equal('4w');
        expect(timeAgo('2025-11-29T12:00:00Z', now)).to.equal('1y');
        expect(timeAgo('bad date', now)).to.equal('');
        expect(compactNumber(BELOW_K_INPUT)).to.equal('999');
        expect(compactNumber(COMPACT_K_INPUT)).to.equal('1.2K');
        expect(compactNumber(-COMPACT_NEGATIVE_K_INPUT)).to.equal('-2.5K');
        expect(compactNumber(COMPACT_M_INPUT)).to.equal('3.4M');
    });

    it('allows only http(s) URLs', () => {
        expect(safeUrl('https://example.com/x')).to.equal('https://example.com/x');
        expect(safeUrl('http://example.com/x')).to.equal('http://example.com/x');
        expect(safeUrl('javascript:alert(1)')).to.equal(null);
        expect(safeUrl('data:text/html,x')).to.equal(null);
        expect(safeUrl('ftp://example.com')).to.equal(null);
        expect(safeUrl('not a url')).to.equal(null);
        expect(safeUrl(null)).to.equal(null);
    });

    it('maps posts to scroll items without raw unsafe URLs', () => {
        const item = toScrollItem(
            post(1, {
                body: 'Body',
                url: null,
                postType: 'Image',
                imageUrls: ['https://example.com/a.png'],
                thumbnailUrl: 'https://example.com/t.jpg',
                nsfw: true,
            }),
        );
        expect(item.id).to.equal('https://example.com/post/1');
        expect(item.title).to.equal('Post 1');
        expect(item.mediaType).to.equal('Image');
        expect(item.imageUrls?.length).to.equal(1);
        expect(item.videoUrl).to.equal(null);
        expect(item.originalUrl).to.equal('https://example.com/post/1');
        expect(item.nsfw).to.equal(true);
        expect(item.stats?.up).to.equal(EXPECTED_UPVOTE_COUNT);
        expect(item.metaLine).to.contain('test community');
    });

    it('keeps audio-only items linkless and maps video posts to their video url', () => {
        const audio = toScrollItem(
            fromMastodonStatus(
                {
                    id: '7',
                    content: '<p>podcast</p>',
                    created_at: '2026-11-29T10:00:00Z',
                    account: { username: 'bob', acct: 'bob@mast.example', url: 'https://mast.example/@bob' },
                    media_attachments: [{ type: 'audio', url: 'https://mast.example/audio.mp3' }],
                },
                'mast.example',
            ),
        );
        expect(audio.url).to.equal(null);
        expect(audio.mediaType).to.equal(null);

        const video = toScrollItem(
            post(VIDEO_POST_ID, { url: null, postType: 'Video', videoUrl: 'https://example.com/v.mp4' }),
        );
        expect(video.url).to.equal('https://example.com/v.mp4');
        expect(video.mediaType).to.equal('Video');

        const link = toScrollItem(post(LINK_POST_ID));
        expect(link.mediaType).to.equal('Link');
        expect(link.url).to.equal('https://example.com/article');
    });
});

describe('eb-post-card', () => {
    it('renders score, byline, badges, title, and stats', async () => {
        const card = document.createElement('eb-post-card') as any;
        card.post = post(1, {
            pinnedLocal: true,
            nsfw: true,
            creatorDisplayName: 'Alice',
            body: 'Some body text',
            thumbnailUrl: 'https://example.com/thumb.jpg',
        });
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        expect(shadow(card, '.score-value')?.textContent).to.equal('1.2K');
        expect(shadow(card, '.link-button')?.textContent).to.equal('test community');
        expect(shadow(card, '.meta-sep')).to.exist;
        expect(shadow(card, '.badge.pinned')?.textContent).to.equal('Pinned');
        expect(shadow(card, '.badge.nsfw')?.textContent).to.equal('NSFW');
        const title = shadow(card, '.card-title') as HTMLAnchorElement;
        expect(title.getAttribute('href')).to.equal('https://example.com/article');
        expect(title.getAttribute('rel')).to.equal('noopener noreferrer');
        expect(shadowAll(card, '.stat').length).to.equal(EXPECTED_STAT_COUNT);
        expect(shadow(card, '.card-text')?.textContent).to.equal('Some body text');
        expect((shadow(card, '.card-thumb') as HTMLImageElement)?.src).to.equal('https://example.com/thumb.jpg');
        card.remove();
    });

    it('rejects unsafe post URLs and renders plain titles', async () => {
        const card = document.createElement('eb-post-card') as any;
        card.post = post(2, { url: 'javascript:alert(1)', thumbnailUrl: 'javascript:alert(1)' });
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        expect(shadow(card, '.card-title')?.tagName.toLowerCase()).to.equal('span');
        expect(shadow(card, '.card-thumb')).to.equal(null);
        card.remove();
    });

    it('renders a Mastodon item without community button or downvotes', async () => {
        const card = document.createElement('eb-post-card') as any;
        card.post = fromMastodonStatus(
            {
                id: '42',
                uri: 'https://mast.example/users/alice/statuses/42',
                url: 'https://mast.example/@alice/42',
                content: '<p>Hello fediverse</p>',
                created_at: '2026-11-29T10:00:00Z',
                favourites_count: 7,
                reblogs_count: 2,
                replies_count: EXPECTED_STAT_COUNT,
                account: {
                    username: 'alice',
                    acct: 'alice@mast.example',
                    url: 'https://mast.example/@alice',
                    display_name: 'Alice',
                },
                media_attachments: [{ type: 'image', url: 'https://mast.example/cat.png', description: 'a cat' }],
            },
            'mast.example',
        );
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        expect(shadow(card, '.score-value')?.textContent).to.equal('9');
        expect(shadow(card, '.link-button')).to.equal(null);
        expect(shadow(card, '.card-title')?.textContent).to.equal('Hello fediverse');
        expect(shadowAll(card, '.stat').length).to.equal(2);
        card.remove();
    });

    it('collapses a content-warned status behind its warning line', async () => {
        const card = document.createElement('eb-post-card') as any;
        card.post = fromMastodonStatus(
            {
                id: '43',
                content: '<p>secret plot twist</p>',
                created_at: '2026-11-29T10:00:00Z',
                edited_at: '2026-11-29T11:00:00Z',
                visibility: 'unlisted',
                spoiler_text: 'Spoiler ahead',
                sensitive: true,
                account: {
                    username: 'alice',
                    acct: 'alice@mast.example',
                    url: 'https://mast.example/@alice',
                },
                media_attachments: [
                    { type: 'image', url: 'https://mast.example/secret.png', description: 'spoiler image' },
                ],
            },
            'mast.example',
        );
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        expect(shadow(card, '.warning-label')?.textContent).to.equal('Spoiler ahead');
        expect(shadow(card, '.card-text')).to.equal(null);
        expect(shadow(card, '.card-meta')?.textContent).to.contain('edited');
        expect(shadow(card, '.card-meta')?.textContent).to.contain('unlisted');
        const toggle = shadow(card, '.warning-toggle') as HTMLButtonElement;
        expect(toggle.getAttribute('aria-expanded')).to.equal('false');
        toggle.click();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(shadow(card, '.card-text')?.textContent).to.equal('secret plot twist');
        const thumb = shadow(card, '.card-thumb') as HTMLImageElement;
        expect(thumb.classList.contains('sensitive-blur')).to.equal(true);
        (shadow(card, '.thumb-button') as HTMLButtonElement).click();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect((shadow(card, '.card-thumb') as HTMLImageElement).classList.contains('sensitive-blur')).to.equal(false);
        card.remove();
    });

    it('renders emoji, chips, poll, and link card on a rich status', async () => {
        const card = document.createElement('eb-post-card') as any;
        card.post = fromMastodonStatus(
            {
                id: '44',
                content: '<p>hi :wave: @bob #fediverse</p>',
                created_at: '2026-11-29T10:00:00Z',
                account: {
                    username: 'alice',
                    acct: 'alice@mast.example',
                    url: 'https://mast.example/@alice',
                },
                media_attachments: [],
                emojis: [{ shortcode: 'wave', url: 'https://mast.example/wave.png' }],
                mentions: [{ acct: 'bob@mast.example', url: 'https://mast.example/@bob' }],
                tags: [{ name: 'fediverse', url: 'https://mast.example/tags/fediverse' }],
                poll: {
                    options: [
                        { title: 'Yes', votes_count: 3 },
                        { title: 'No', votes_count: 1 },
                    ],
                    multiple: false,
                    own_votes: [0],
                },
                card: {
                    url: 'https://example.com/article',
                    title: 'Linked article',
                    description: 'A description',
                    image: 'https://example.com/card.png',
                },
            } as never,
            'mast.example',
        );
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        const emoji = shadow(card, '.emoji-img') as HTMLImageElement;
        expect(emoji?.getAttribute('alt')).to.equal(':wave:');
        const chips = shadowAll(card, '.chip');
        expect(chips.length).to.equal(2);
        expect((chips[0] as HTMLAnchorElement).getAttribute('href')).to.equal('https://mast.example/@bob');
        expect(shadow(card, '.poll-label')?.textContent).to.equal('✓ Yes');
        expect(shadow(card, '.poll-value')?.textContent).to.equal('75%');
        const linkCard = shadow(card, '.link-card') as HTMLAnchorElement;
        expect(linkCard?.getAttribute('href')).to.equal('https://example.com/article');
        expect(shadow(card, '.link-card-title')?.textContent).to.equal('Linked article');
        card.remove();
    });
});

describe('eb-community-card', () => {
    it('renders the icon fallback, name, and stats', async () => {
        const card = document.createElement('eb-community-card') as any;
        card.community = community(1, { local: true, description: 'A test community' });
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        expect(shadow(card, '.icon-fallback')?.textContent).to.equal('C');
        expect(shadow(card, '.community-name')?.textContent).to.equal('!community1 · local');
        expect(shadow(card, '.community-description')?.textContent).to.equal('A test community');
        expect(shadow(card, '.community-stats')?.textContent).to.contain('1K subscribers');
        card.remove();
    });

    it('uses a safe icon image when provided', async () => {
        const card = document.createElement('eb-community-card') as any;
        card.community = community(2, { icon: 'https://example.com/icon.png' });
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        const img = shadow(card, '.community-icon img') as HTMLImageElement;
        expect(img.getAttribute('src')).to.equal('https://example.com/icon.png');
        expect(img.getAttribute('alt')).to.equal('');
        expect(shadow(card, '.icon-fallback')).to.equal(null);
        card.remove();
    });
});
