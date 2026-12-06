import './setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/post-card/post-card';
import '../src/web-components/community-card/community-card';
import { compactNumber, timeAgo } from '../src/services/format';
import { safeUrl } from '../src/services/url';
import { toScrollItem } from '../src/services/scroll-item';
import { community, post, shadow, shadowAll } from './helpers';

const BELOW_K_INPUT = 999;
const COMPACT_K_INPUT = 1234;
const COMPACT_NEGATIVE_K_INPUT = 2500;
const COMPACT_M_INPUT = 3_400_000;
const EXPECTED_UPVOTE_COUNT = 1300;
const EXPECTED_STAT_COUNT = 3;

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
                imageUrls: ['https://example.com/a.png'],
                videoUrl: 'https://example.com/v.mp4',
                thumbnailUrl: 'https://example.com/t.jpg',
                linkUrl: 'https://example.com/link',
                nsfw: true,
            }),
        );
        expect(item.id).to.equal(1);
        expect(item.title).to.equal('Post 1');
        expect(item.mediaType).to.equal(null);
        expect(item.imageUrls?.length).to.equal(1);
        expect(item.videoUrl).to.equal('https://example.com/v.mp4');
        expect(item.originalUrl).to.equal('https://example.com/post/1');
        expect(item.nsfw).to.equal(true);
        expect(item.stats?.up).to.equal(EXPECTED_UPVOTE_COUNT);
        expect(item.metaLine).to.contain('test community');
    });
});

describe('lvs-post-card', () => {
    it('renders score, byline, badges, title, and stats', async () => {
        const card = document.createElement('lvs-post-card') as any;
        card.post = post(1, { pinnedLocal: true, nsfw: true, creatorDisplayName: 'Alice' });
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
        card.remove();
    });

    it('rejects unsafe post URLs and renders plain titles', async () => {
        const card = document.createElement('lvs-post-card') as any;
        card.post = post(2, { url: 'javascript:alert(1)', thumbnailUrl: 'javascript:alert(1)' });
        document.body.appendChild(card);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        expect(shadow(card, '.card-title')?.tagName.toLowerCase()).to.equal('span');
        expect(shadow(card, '.card-thumb')).to.equal(null);
        card.remove();
    });
});

describe('lvs-community-card', () => {
    it('renders the icon fallback, name, and stats', async () => {
        const card = document.createElement('lvs-community-card') as any;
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
        const card = document.createElement('lvs-community-card') as any;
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
