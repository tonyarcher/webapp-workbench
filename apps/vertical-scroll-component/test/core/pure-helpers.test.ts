import { expect } from '@esm-bundle/chai';
import { compactNumber, timeAgo } from '../../src/util/format';
import { safeUrl } from '../../src/util/url';
import { playedCommands, syncCommands } from '../../src/media/embed-playback';
import { stripImageProxy } from '../../src/embeds/util';
import { EMBED_PROVIDERS, embedPosterFor, embedProviderForUrl, embedUrlFor } from '../../src/embeds';
import { YOUTUBE } from '../../src/embeds/youtube';
import { TIKTOK } from '../../src/embeds/tiktok';
import { INSTAGRAM, instagramId } from '../../src/embeds/instagram';
import { REDGIFS } from '../../src/embeds/redgifs';
import {
    aspectRatioFromUrl,
    classifyScrollItem,
    extractImageUrls,
    isTiktokPhotoUrl,
    resolveVideoUrl,
    shouldEmitTimeEnded,
} from '../../src/media/media';
import { item } from './helpers';

const BELOW_K_INPUT = 999;
const COMPACT_K_INPUT = 1234;
const COMPACT_NEGATIVE_K_INPUT = 1500;
const COMPACT_M_INPUT = 3_400_000;
const SEEK_POSITION_S = 7;
const ITEM_ID_3 = 3;
const ITEM_ID_4 = 4;
const ITEM_ID_5 = 5;
const ITEM_ID_6 = 6;
const ITEM_ID_7 = 7;
const ITEM_ID_8 = 8;
const ASPECT_WIDTH = 1280;
const ASPECT_HEIGHT = 720;
const NEAR_END_S = 29.8;
const DURATION_S = 30;
const EARLY_TIME_S = 5;

describe('formatting and URL safety', () => {
    it('formats relative times and compact counts', () => {
        const now = Date.parse('2026-11-29T12:00:00Z');
        expect(timeAgo('2026-11-29T11:59:30Z', now)).to.equal('just now');
        expect(timeAgo('2026-11-29T11:58:00Z', now)).to.equal('2m');
        expect(timeAgo('2026-11-29T09:00:00Z', now)).to.equal('3h');
        expect(timeAgo('2026-11-27T12:00:00Z', now)).to.equal('2d');
        expect(timeAgo('2026-11-01T12:00:00Z', now)).to.equal('4w');
        expect(timeAgo('2025-11-29T12:00:00Z', now)).to.equal('1y');
        expect(timeAgo('nonsense', now)).to.equal('');
        expect(timeAgo('2026-11-30T12:00:00Z', now)).to.equal('');

        expect(compactNumber(BELOW_K_INPUT)).to.equal('999');
        expect(compactNumber(COMPACT_K_INPUT)).to.equal('1.2K');
        expect(compactNumber(-COMPACT_NEGATIVE_K_INPUT)).to.equal('-1.5K');
        expect(compactNumber(COMPACT_M_INPUT)).to.equal('3.4M');
    });

    it('allows only http(s) URLs', () => {
        expect(safeUrl('https://ok.example/x')).to.equal('https://ok.example/x');
        expect(safeUrl('http://ok.example/x')).to.equal('http://ok.example/x');
        expect(safeUrl('javascript:alert(1)')).to.equal(null);
        expect(safeUrl('data:text/html,x')).to.equal(null);
        expect(safeUrl('ftp://ok.example/x')).to.equal(null);
        expect(safeUrl('not a url')).to.equal(null);
        expect(safeUrl(null)).to.equal(null);
    });
});

describe('embed playback commands', () => {
    it('mutes before play when sound is off and never mutes when sound is on', () => {
        expect(syncCommands(false, false)).to.deep.equal(['pause']);
        expect(syncCommands(false, true)).to.deep.equal(['pause']);
        expect(syncCommands(true, false)).to.deep.equal(['mute', 'play']);
        expect(syncCommands(true, true)).to.deep.equal(['play', 'unmute']);
        expect(playedCommands(false)).to.deep.equal([]);
        expect(playedCommands(true)).to.deep.equal(['unmute']);
    });
});

describe('embed providers', () => {
    it('parses YouTube watch, shorts, live, embed, and short-link URLs', () => {
        expect(YOUTUBE.id('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).to.equal('dQw4w9WgXcQ');
        expect(YOUTUBE.id('https://youtube.com/shorts/dQw4w9WgXcQ')).to.equal('dQw4w9WgXcQ');
        expect(YOUTUBE.id('https://m.youtube.com/live/dQw4w9WgXcQ')).to.equal('dQw4w9WgXcQ');
        expect(YOUTUBE.id('https://www.youtube.com/embed/dQw4w9WgXcQ')).to.equal('dQw4w9WgXcQ');
        expect(YOUTUBE.id('https://youtu.be/dQw4w9WgXcQ')).to.equal('dQw4w9WgXcQ');
        expect(YOUTUBE.id('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).to.equal('dQw4w9WgXcQ');
        expect(YOUTUBE.id('https://www.youtube.com/watch?v=short')).to.equal(null);
        expect(YOUTUBE.id('https://youtu.be/')).to.equal(null);
        expect(YOUTUBE.id('')).to.equal(null);
        expect(YOUTUBE.id('https://example.com/watch?v=dQw4w9WgXcQ')).to.equal(null);
        expect(YOUTUBE.embedUrl('https://youtu.be/dQw4w9WgXcQ', {})).to.contain(
            'youtube-nocookie.com/embed/dQw4w9WgXcQ',
        );
        expect(YOUTUBE.poster('dQw4w9WgXcQ')).to.contain('i.ytimg.com');
        expect(YOUTUBE.iframeReferrerPolicy).to.equal('strict-origin-when-cross-origin');
    });

    it('parses TikTok ids, embeds, and player messages', () => {
        expect(TIKTOK.id('https://www.tiktok.com/@user/video/1234567890')).to.equal('1234567890');
        expect(TIKTOK.id('https://m.tiktok.com/v/1234567890.html')).to.equal('1234567890');
        expect(TIKTOK.id('https://www.tiktok.com/embed/v2/1234567890')).to.equal('1234567890');
        expect(TIKTOK.id('https://www.tiktokv.com/share/video/1234567890/')).to.equal('1234567890');
        expect(TIKTOK.id('https://vm.tiktok.com/ZMxxxx/')).to.equal(null);
        expect(TIKTOK.id('https://www.tiktok.com/@u/video/123')).to.equal(null);
        expect(TIKTOK.id('')).to.equal(null);
        expect(embedUrlFor('https://www.tiktok.com/@u/video/1234567890', { loop: false })).to.contain('loop=0');
        expect(embedUrlFor('https://www.tiktok.com/@u/video/1234567890')).to.contain('loop=1');
        expect(TIKTOK.poster('1234567890')).to.equal(null);

        const flag = { 'x-tiktok-player': true };
        expect(TIKTOK.isPlayerReadyMessage?.({ type: 'onPlayerReady', ...flag })).to.equal(true);
        expect(TIKTOK.isPlayerReadyMessage?.({ type: 'onPlayerReady', 'x-tiktok-embed': true })).to.equal(false);
        expect(TIKTOK.parsePlayerMessage?.({ type: 'onStateChange', value: 1, ...flag })).to.deep.equal({
            type: 'playing',
        });
        expect(TIKTOK.parsePlayerMessage?.({ type: 'onStateChange', value: 2, ...flag })).to.deep.equal({
            type: 'paused',
        });
        expect(TIKTOK.parsePlayerMessage?.({ type: 'onStateChange', value: 0, ...flag })).to.deep.equal({
            type: 'ended',
        });
        expect(TIKTOK.parsePlayerMessage?.({ type: 'onStateChange', value: 9, ...flag })).to.equal(null);
        expect(
            TIKTOK.parsePlayerMessage?.({
                type: 'onCurrentTime',
                value: { currentTime: 3, duration: 10 },
                ...flag,
            }),
        ).to.deep.equal({ type: 'time', currentTime: 3, duration: 10 });
        expect(
            TIKTOK.parsePlayerMessage?.({ type: 'onCurrentTime', value: { currentTime: 3, duration: 0 }, ...flag }),
        ).to.equal(null);
        expect(TIKTOK.parsePlayerMessage?.(null)).to.equal(null);

        const messages: unknown[] = [];
        const win = { postMessage: (data: unknown) => messages.push(data) } as unknown as Window;
        TIKTOK.commandPlayer?.(win, 'unmute');
        TIKTOK.commandPlayer?.(win, 'play');
        TIKTOK.seekPlayer?.(win, SEEK_POSITION_S);
        expect(messages).to.deep.equal([
            { type: 'unMute', 'x-tiktok-player': true },
            { type: 'play', 'x-tiktok-player': true },
            { type: 'seekTo', value: 7, 'x-tiktok-player': true },
        ]);
    });

    it('parses Instagram and Redgifs URLs', () => {
        expect(instagramId('https://www.instagram.com/reel/CxYz123AbCd/')).to.equal('CxYz123AbCd');
        expect(instagramId('https://www.instagram.com/p/CxYz123AbCd/')).to.equal('CxYz123AbCd');
        expect(instagramId('https://www.instagram.com/someone/reel/CxYz123AbCd/')).to.equal('CxYz123AbCd');
        expect(instagramId('https://instagr.am/reel/CxYz123AbCd/')).to.equal('CxYz123AbCd');
        expect(instagramId('https://l.instagram.com/p/CxYz123AbCd/')).to.equal(null);
        expect(instagramId('https://www.instagram.com/share/reel/xxxx/')).to.equal(null);
        expect(instagramId('https://www.instagram.com/reel/abc/')).to.equal(null);
        expect(instagramId('')).to.equal(null);
        expect(INSTAGRAM.embedUrl('https://www.instagram.com/reel/CxYz123AbCd/', {})).to.contain(
            '/p/CxYz123AbCd/embed',
        );
        expect(REDGIFS.id('https://www.redgifs.com/watch/abc')).to.equal('abc');
        expect(REDGIFS.embedUrl('https://www.redgifs.com/watch/abc', {})).to.contain('redgifs.com/ifr/abc');
        expect(REDGIFS.poster('abc')).to.equal(null);
    });

    it('looks providers up by URL and resolves posters', () => {
        expect(embedProviderForUrl(null)).to.equal(null);
        expect(embedProviderForUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.name).to.equal('youtube');
        expect(embedProviderForUrl('https://example.com/plain')).to.equal(null);
        expect(embedUrlFor(null)).to.equal(null);
        expect(embedUrlFor('https://example.com/plain')).to.equal(null);
        expect(embedPosterFor(null)).to.equal(null);
        expect(embedPosterFor('https://example.com/plain')).to.equal(null);
        expect(embedPosterFor('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).to.contain('i.ytimg.com');
        expect(EMBED_PROVIDERS.length).to.be.greaterThan(0);
    });
});

describe('post media helpers', () => {
    it('classifies media kinds', () => {
        expect(classifyScrollItem(item(1, { mediaType: 'Image' }))).to.equal('image');
        expect(classifyScrollItem(item(2, { mediaType: 'Video', videoUrl: null }))).to.equal('video');
        expect(classifyScrollItem(item(ITEM_ID_3, { mediaType: 'Discussion' }))).to.equal('text');
        expect(classifyScrollItem(item(ITEM_ID_4, { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }))).to.equal(
            'video',
        );
        expect(classifyScrollItem(item(ITEM_ID_5, { url: 'https://example.com/v.mp4' }))).to.equal('video');
        expect(classifyScrollItem(item(ITEM_ID_6, { url: 'https://example.com/a.png' }))).to.equal('image');
        expect(classifyScrollItem(item(ITEM_ID_7, { url: 'https://example.com/article' }))).to.equal('link');
        expect(classifyScrollItem(item(ITEM_ID_8, {}))).to.equal('text');
    });

    it('extracts and dedupes images, including proxied and markdown images', () => {
        const proxied = 'https://x.example/image_proxy?url=https://real.example/a.png';
        const urls = extractImageUrls(
            item(1, {
                url: proxied,
                body: '![a](https://real.example/a.png) ![b](https://real.example/b.webp)',
            }),
        );
        expect(urls).to.deep.equal([proxied, 'https://real.example/a.png', 'https://real.example/b.webp']);
        expect(stripImageProxy(proxied)).to.equal('https://real.example/a.png');
        expect(stripImageProxy('https://x.example/proxy/image?url=https://real.example/c.jpg')).to.equal(
            'https://real.example/c.jpg',
        );
        expect(stripImageProxy('not a url')).to.equal('not a url');
    });

    it('detects aspect ratios, TikTok photos, time endings, and direct sources', () => {
        expect(aspectRatioFromUrl('https://x.example/pictrs/img_1280x720.png')).to.equal(ASPECT_WIDTH / ASPECT_HEIGHT);
        expect(aspectRatioFromUrl('https://x.example/plain.png')).to.equal(null);
        expect(aspectRatioFromUrl(null)).to.equal(null);
        expect(isTiktokPhotoUrl('https://www.tiktok.com/@user/photo/7123456789012345678')).to.equal(true);
        expect(isTiktokPhotoUrl('https://m.tiktok.com/v/7123456789012345678')).to.equal(false);
        expect(isTiktokPhotoUrl(null)).to.equal(false);
        expect(shouldEmitTimeEnded(NEAR_END_S, DURATION_S)).to.equal(true);
        expect(shouldEmitTimeEnded(10, DURATION_S)).to.equal(false);
        expect(shouldEmitTimeEnded(EARLY_TIME_S, 0)).to.equal(false);
        expect(shouldEmitTimeEnded(Number.NaN, DURATION_S)).to.equal(false);

        expect(resolveVideoUrl(null)).to.deep.equal({ src: null, poster: null, candidates: [] });
        expect(resolveVideoUrl('https://example.com/v.mp4')).to.deep.equal({
            src: 'https://example.com/v.mp4',
            poster: null,
            candidates: [],
        });
        expect(resolveVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).to.deep.equal({
            src: null,
            poster: null,
            candidates: [],
        });
        expect(resolveVideoUrl('javascript:alert(1)')).to.deep.equal({
            src: null,
            poster: null,
            candidates: [],
        });
    });
});
