import { expect } from '@esm-bundle/chai';
import { parseLinkList, isTiktokHost, isInstagramHost } from '../src/services/parse-list';
import {
    AUTO_ADVANCE_KEY,
    SESSION_KEY,
    clearSession,
    loadAutoAdvance,
    loadSession,
    parseSession,
    saveAutoAdvance,
    saveProgress,
    saveSession,
    saveSessionItems,
    serializeSession,
} from '../src/services/session-store';
import { toScrollItem } from '../src/services/to-scroll-item';
import {
    playerInfoFromPayload,
    resolveTiktokMeta,
    videoDetailInfoFromPage,
    watchedOEmbedIndex,
} from '../src/services/resolve-oembed';
import { link } from './helpers';

describe('clipstack services', () => {
    beforeEach(() => localStorage.clear());

    it('classifies provider hosts', () => {
        expect(isTiktokHost('www.tiktok.com')).to.equal(true);
        expect(isTiktokHost('tiktokv.com')).to.equal(true);
        expect(isTiktokHost('vm.tiktok.com')).to.equal(true);
        expect(isTiktokHost('vm.example.com')).to.equal(false);
        expect(isInstagramHost('instagr.am')).to.equal(true);
        expect(isInstagramHost('example.com')).to.equal(false);
    });

    it('parses, dedupes, and skips links with reasons', () => {
        const result = parseLinkList(
            [
                'Date: 2026-11-29 10:00:00 GMT',
                'https://www.tiktok.com/@alice/video/1234567890',
                'https://www.tiktok.com/@alice/video/1234567890',
                'https://vm.tiktok.com/ZMxxxx/',
                'https://www.instagram.com/reel/CxYz123AbCd/',
                'https://example.com/watch/1234567890',
                'https://www.tiktok.com/@bob/video/abc',
            ].join('\n'),
        );
        expect(result.items.length).to.equal(2);
        expect(result.items[0]?.author).to.equal('alice');
        expect(result.items[0]?.date).to.equal('2026-11-29 10:00:00 GMT');
        expect(result.items[1]?.provider).to.equal('instagram');
        expect(result.skipped.map((entry) => entry.reason)).to.deep.equal(['short-link', 'unsupported', 'no-id']);
    });

    it('parses TikTok id variants and Instagram nested paths', () => {
        const result = parseLinkList(
            [
                'https://www.tiktok.com/@u/video/111111',
                'https://www.tiktok.com/@u/photo/222222',
                'https://m.tiktok.com/v/333333.html',
                'https://www.tiktok.com/embed/v2/444444',
                'https://www.tiktok.com/player/v1/555555',
                'https://www.instagram.com/someone/reel/CxYz123AbCd/',
                'https://l.instagram.com/p/CxYz123AbCd/',
            ].join('\n'),
        );
        expect(result.items.map((item) => item.id)).to.deep.equal([
            '111111',
            '222222',
            '333333',
            '444444',
            '555555',
            'CxYz123AbCd',
        ]);
        expect(result.items.find((item) => item.provider === 'instagram')?.author).to.equal('someone');
        expect(result.skipped[0]?.reason).to.equal('short-link');
    });

    it('ignores unsafe URLs and malformed date lines', () => {
        const result = parseLinkList(
            ['javascript:alert(1)', 'Date:', 'Date: 2026-11-29', 'https://example.com/plain'].join('\n'),
        );
        expect(result.items.length).to.equal(0);
        expect(result.skipped.map((entry) => entry.reason)).to.deep.equal(['unsupported']);
    });

    it('handles CSV separators and trailing punctuation', () => {
        const result = parseLinkList(
            'title,https://www.tiktok.com/@u/video/111111;https://www.tiktok.com/@v/video/222222)',
        );
        expect(result.items.map((item) => item.id)).to.deep.equal(['111111', '222222']);
    });

    it('validates and serializes sessions', () => {
        expect(parseSession(null)).to.equal(null);
        expect(parseSession('not json')).to.equal(null);
        expect(parseSession(JSON.stringify({ version: 2, items: [link('111111')] }))).to.equal(null);
        const session = {
            version: 1 as const,
            items: [link('111111', { author: 'alice', postedDate: '2024-12-19' })],
            skipped: [{ url: 'https://vm.tiktok.com/ZMxxxx/', reason: 'short-link' as const }],
            activeIndex: 1,
            maxSeen: 2,
        };
        expect(serializeSession(session)).to.contain('"author":"alice"');
        saveSession(session);
        expect(loadSession()?.activeIndex).to.equal(1);
        expect(loadSession()?.items[0]?.postedDate).to.equal('2024-12-19');
        saveProgress(0, 0);
        expect(loadSession()?.maxSeen).to.equal(0);
        saveSessionItems([link('111111', { title: 'Enriched' })]);
        expect(loadSession()?.items[0]?.title).to.equal('Enriched');
        clearSession();
        expect(localStorage.getItem(SESSION_KEY)).to.equal(null);
    });

    it('reads legacy session keys and filters malformed entries', () => {
        localStorage.setItem(
            'tts-session',
            JSON.stringify({
                version: 1,
                items: [
                    { id: '111111', url: 'https://www.tiktok.com/@u/video/111111' },
                    { id: '', url: 'https://example.com' },
                    'not an item',
                ],
                skipped: [
                    { url: 'https://vm.tiktok.com/ZMxxxx/', reason: 'short-link' },
                    { url: 'https://example.com', reason: 'bogus' },
                ],
                activeIndex: -4,
            }),
        );
        localStorage.setItem('tts-session-progress', JSON.stringify({ activeIndex: 0, maxSeen: 1 }));
        const session = loadSession();
        expect(session?.items.length).to.equal(1);
        expect(session?.skipped.length).to.equal(1);
        expect(session?.activeIndex).to.equal(0);
        expect(session?.maxSeen).to.equal(1);

        localStorage.setItem('cs-session-progress', 'not json');
        expect(loadSession()).to.equal(null);
        localStorage.setItem('cs-session', 'not json');
        expect(loadSession()).to.equal(null);
        saveSessionItems([link('111111')]);
        expect(loadSession()).to.equal(null);
    });

    it('handles storage failures without throwing', () => {
        const original = window.localStorage;
        const throwing = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('blocked');
            },
            removeItem: () => {
                throw new Error('blocked');
            },
        } as unknown as Storage;
        Object.defineProperty(window, 'localStorage', { value: throwing, configurable: true });
        try {
            expect(loadAutoAdvance(throwing)).to.equal(false);
            saveAutoAdvance(true, throwing);
            expect(loadSession()).to.equal(null);
            saveSession({
                version: 1,
                items: [link('111111')],
                skipped: [],
                activeIndex: 0,
                maxSeen: 0,
            });
            saveProgress(0, 0);
            saveSessionItems([link('111111')]);
            clearSession();
        } finally {
            Object.defineProperty(window, 'localStorage', { value: original, configurable: true });
        }
    });

    it('persists the auto-advance preference', () => {
        expect(loadAutoAdvance()).to.equal(false);
        saveAutoAdvance(true);
        expect(localStorage.getItem(AUTO_ADVANCE_KEY)).to.equal('1');
        expect(loadAutoAdvance()).to.equal(true);
        saveAutoAdvance(false);
        expect(loadAutoAdvance()).to.equal(false);
    });

    it('maps clip links to scroll items', () => {
        const SCROLL_TOTAL = 3;
        const item = toScrollItem(
            link('1234567890', {
                author: 'alice',
                authorName: 'Alice',
                date: '2026-11-29 10:00:00',
                title: 'A clip',
                thumbnailUrl: 'https://example.com/poster.jpg',
            }),
            0,
            SCROLL_TOTAL,
        );
        expect(item.id).to.equal('1234567890');
        expect(item.title).to.equal('A clip');
        expect(item.mediaType).to.equal('Video');
        expect(item.date).to.equal('2026-11-29 10:00:00');
        expect(item.author).to.equal('alice');
        expect(item.authorName).to.equal('Alice');
        expect(item.thumbnailUrl).to.equal('https://example.com/poster.jpg');
        expect(item.metaLine).to.contain('1 of 3');
    });

    it('probes only the watched clip', () => {
        const WATCHED_TOTAL = 3;
        expect(watchedOEmbedIndex(0, WATCHED_TOTAL)).to.equal(0);
        expect(watchedOEmbedIndex(2, WATCHED_TOTAL)).to.equal(2);
        expect(watchedOEmbedIndex(WATCHED_TOTAL, WATCHED_TOTAL)).to.equal(null);
        expect(watchedOEmbedIndex(-1, WATCHED_TOTAL)).to.equal(null);
    });

    it('extracts oEmbed fields from the player payload', () => {
        const info = playerInfoFromPayload('1234567890', {
            items: [
                {
                    desc: 'A clip',
                    author_info: { unique_id: 'alice', nickname: 'Alice' },
                    video_info: { origin_cover: { url_list: ['https://example.com/cover.jpg'] } },
                },
            ],
        });
        expect(info?.author).to.equal('alice');
        expect(info?.authorName).to.equal('Alice');
        expect(info?.title).to.equal('A clip');
        expect(info?.pageUrl).to.equal('https://www.tiktok.com/@alice/video/1234567890');
        expect(info?.thumbnailUrl).to.equal('https://example.com/cover.jpg');
        expect(playerInfoFromPayload('1234567890', {})).to.equal(null);
        expect(playerInfoFromPayload('1234567890', null)).to.equal(null);
    });

    it('reads metadata out of the watch page rehydration payload', () => {
        const page = (payload: unknown): string =>
            `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(payload)}</script>`;
        const info = videoDetailInfoFromPage(
            '1234567890',
            page({
                __DEFAULT_SCOPE__: {
                    'webapp.video-detail': {
                        itemInfo: {
                            itemStruct: {
                                desc: 'clip desc',
                                createTime: '1734609730',
                                author: { uniqueId: 'alice', nickname: 'Alice' },
                                video: { cover: 'https://example.com/cover.jpg' },
                            },
                        },
                    },
                },
            }),
        );
        expect(info?.title).to.equal('clip desc');
        expect(info?.author).to.equal('alice');
        expect(info?.thumbnailUrl).to.equal('https://example.com/cover.jpg');
        expect(info?.postedDate).to.equal('2024-12-19');
        expect(videoDetailInfoFromPage('1234567890', '<html></html>')).to.equal(null);
        expect(videoDetailInfoFromPage('1234567890', '__UNIVERSAL_DATA_FOR_REHYDRATION__ no braces')).to.equal(null);
        expect(
            videoDetailInfoFromPage('1234567890', '__UNIVERSAL_DATA_FOR_REHYDRATION__ {not json}</script>'),
        ).to.equal(null);
        expect(videoDetailInfoFromPage('1234567890', page({ __DEFAULT_SCOPE__: {} }))).to.equal(null);
    });

    it('fetches the proxied player endpoint for metadata', async () => {
        const originalFetch = window.fetch;
        const calls: string[] = [];
        window.fetch = (async (url: string) => {
            calls.push(url);
            return new Response(
                JSON.stringify({ items: [{ author_info: { unique_id: 'alice' }, desc: 'Fallback title' }] }),
            );
        }) as typeof fetch;
        try {
            const info = await resolveTiktokMeta('1234567890');
            expect(calls[0]).to.equal('meta/1234567890');
            expect(info?.title).to.equal('Fallback title');
        } finally {
            window.fetch = originalFetch;
        }
    });
});
