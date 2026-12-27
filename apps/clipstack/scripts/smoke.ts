// vertical-scroll-component registers its custom elements at import time; Node has
// no DOM, so stub the bare minimum globals before importing the package.
class StubHTMLElement {}
Object.defineProperty(globalThis, 'HTMLElement', { value: StubHTMLElement, configurable: true });
Object.defineProperty(globalThis, 'customElements', { value: { define: () => {} }, configurable: true });
Object.defineProperty(globalThis, 'document', {
    value: {
        createComment: () => ({}),
        createTreeWalker: () => null,
    },
    configurable: true,
});

const { classifyScrollItem } = await import('vertical-scroll-component');
const { parseLinkList } = await import('../src/services/parse-list');
const { toScrollItem } = await import('../src/services/to-scroll-item');
const { AUTO_ADVANCE_KEY, loadAutoAdvance, parseSession, saveAutoAdvance, serializeSession } =
    await import('../src/services/session-store');
const { watchedOEmbedIndex, playerInfoFromPayload, videoDetailInfoFromPage, resolveTiktokOEmbed } =
    await import('../src/services/resolve-oembed');

const EXPECTED_SKIPPED = 3;
const EXPECTED_INSTAGRAM_PLAYABLE = 3;
const SCROLL_TOTAL = 3;
const WATCHED_TOTAL = 10;
const MID_WATCHED_INDEX = 4;
const LAST_WATCHED_INDEX = 9;
const EXPECTED_SESSION_INDEX = 12;

function assert(cond: unknown, msg: string): void {
    if (!cond) throw new Error(`FAIL: ${msg}`);
}

// one URL per line (two playable)
{
    const r = parseLinkList('https://www.tiktok.com/@a/video/111111\nhttps://www.tiktok.com/@b/video/222222');
    assert(r.items.length === 2, 'two playable per line');
    assert(r.items[0]!.id === '111111', 'first id');
    assert(r.items[1]!.id === '222222', 'second id');
}

// URL buried in junk text
{
    const r = parseLinkList('Check this out: https://www.tiktok.com/@a/video/333333 — so good!');
    assert(r.items.length === 1, 'buried url parsed');
    assert(r.items[0]!.id === '333333', 'buried url id');
}

// CSV with header url,title and a url column
{
    const r = parseLinkList('url,title\nhttps://www.tiktok.com/@a/video/444444,My video');
    assert(r.items.length === 1, 'csv url column parsed');
    assert(r.items[0]!.id === '444444', 'csv url column id');
}

// quoted CSV field
{
    const r = parseLinkList('"https://www.tiktok.com/@a/video/555555",other"');
    assert(r.items.length === 1, 'quoted csv field parsed');
    assert(r.items[0]!.id === '555555', 'quoted csv field id');
}

// @user/video/{id} extracts author + id
{
    const r = parseLinkList('https://www.tiktok.com/@cooluser/video/666666');
    assert(r.items.length === 1, 'author video parsed');
    assert(r.items[0]!.id === '666666', 'author video id');
    assert(r.items[0]!.author === 'cooluser', 'author extracted');
}

// m.tiktok.com/v/{id}.html
{
    const r = parseLinkList('https://m.tiktok.com/v/777777.html');
    assert(r.items.length === 1, 'mobile v parsed');
    assert(r.items[0]!.id === '777777', 'mobile v id');
}

// tiktok.com/embed/v2/{id}
{
    const r = parseLinkList('https://www.tiktok.com/embed/v2/888888');
    assert(r.items.length === 1, 'embed v2 parsed');
    assert(r.items[0]!.id === '888888', 'embed v2 id');
}

// tiktok.com/player/v1/{id}
{
    const r = parseLinkList('https://www.tiktok.com/player/v1/999999');
    assert(r.items.length === 1, 'player v1 parsed');
    assert(r.items[0]!.id === '999999', 'player v1 id');
}

// query-string junk on a video URL still extracts id
{
    const r = parseLinkList('https://www.tiktok.com/@a/video/101010?lang=en&share_token=abc');
    assert(r.items.length === 1, 'query junk parsed');
    assert(r.items[0]!.id === '101010', 'query junk id');
}

// short links skipped
{
    const r = parseLinkList(
        'https://vm.tiktok.com/ZMxxxx/\nhttps://vt.tiktok.com/ZSxxxx/\nhttps://www.tiktok.com/t/ZTxxxx/',
    );
    assert(r.items.length === 0, 'short links not playable');
    assert(r.skipped.length === EXPECTED_SKIPPED, 'three short links skipped');
    assert(
        r.skipped.every((s) => s.reason === 'short-link'),
        'short-link reasons',
    );
}

// photo post with short/non-numeric id skipped no-id
{
    const r = parseLinkList('https://www.tiktok.com/@user/photo/123');
    assert(r.items.length === 0, 'short photo id not playable');
    assert(r.skipped.length === 1, 'short photo id skipped');
    assert(r.skipped[0]!.reason === 'no-id', 'short photo id reason no-id');
}

// TikTok photo post with playable id is imported
{
    const r = parseLinkList('https://www.tiktok.com/@photo_user/photo/7123456789012345678');
    assert(r.items.length === 1, 'photo post parsed');
    assert(r.skipped.length === 0, 'photo post not skipped');
    assert(r.items[0]!.id === '7123456789012345678', 'photo post id');
    assert(r.items[0]!.provider === 'tiktok', 'photo post provider');
    assert(r.items[0]!.author === 'photo_user', 'photo post author');
    assert(r.items[0]!.url === 'https://www.tiktok.com/@photo_user/photo/7123456789012345678', 'photo post keeps url');
}

// non-tiktok skipped
{
    const r = parseLinkList('https://example.com/x');
    assert(r.items.length === 0, 'non-tiktok not playable');
    assert(r.skipped.length === 1, 'non-tiktok skipped');
    assert(r.skipped[0]!.reason === 'unsupported', 'unsupported host reason');
}

// duplicate video id kept once (first)
{
    const r = parseLinkList('https://www.tiktok.com/@a/video/121212\nhttps://www.tiktok.com/@b/video/121212');
    assert(r.items.length === 1, 'duplicate id deduped');
    assert(r.items[0]!.author === 'a', 'first author kept');
}

// order preserved
{
    const r = parseLinkList(
        'https://www.tiktok.com/@a/video/131313\nhttps://www.tiktok.com/@b/video/141414\nhttps://www.tiktok.com/@c/video/151515',
    );
    assert(r.items.map((i) => i.id).join(',') === '131313,141414,151515', 'order preserved');
}

// empty string → empty
{
    const r = parseLinkList('');
    assert(r.items.length === 0, 'empty items');
    assert(r.skipped.length === 0, 'empty skipped');
}

// trailing punctuation still parses
{
    const r = parseLinkList('https://www.tiktok.com/@u/video/161616,');
    assert(r.items.length === 1, 'trailing comma parsed');
    assert(r.items[0]!.id === '161616', 'trailing comma id');
}

// official data-export Like List (tiktokv.com/share/video/{id} + Date: line)
{
    const r = parseLinkList(
        'Date: 2026-06-07 01:25:56 UTC\nLink: https://www.tiktokv.com/share/video/7450092027154566446/\n\nDate: 2026-06-07 00:57:49 UTC\nLink: https://www.tiktokv.com/share/video/7454316961237978411/',
    );
    assert(r.items.length === 2, 'export two playable');
    assert(r.skipped.length === 0, 'export none skipped');
    assert(r.items[0]!.id === '7450092027154566446', 'export first id');
    assert(r.items[0]!.url === 'https://www.tiktokv.com/share/video/7450092027154566446/', 'export keeps share url');
    assert(r.items[0]!.date === '2026-06-07 01:25:56 UTC', 'export date attached');
    assert(r.items[1]!.id === '7454316961237978411', 'export second id');
    assert(r.items[1]!.date === '2026-06-07 00:57:49 UTC', 'export second date');
}

// Date: before a skipped short-link must not stamp the next playable item
{
    const r = parseLinkList(
        'Date: 2026-01-01 00:00:00 UTC\nLink: https://vm.tiktok.com/ZMxxxx/\nLink: https://www.tiktok.com/@a/video/123456',
    );
    assert(r.items.length === 1, 'short-link then playable');
    assert(r.skipped.length === 1 && r.skipped[0]!.reason === 'short-link', 'short-link skipped');
    assert(r.items[0]!.date === undefined, 'date consumed by skipped link');
}

// bare tiktokv share url (no Date line) still kept
{
    const r = parseLinkList('https://www.tiktokv.com/share/video/7648217925408607502/');
    assert(r.items.length === 1, 'bare share playable');
    assert(r.items[0]!.url === 'https://www.tiktokv.com/share/video/7648217925408607502/', 'bare share kept');
}

// Instagram reel + /p/ + nested user path
{
    const r = parseLinkList(
        'https://www.instagram.com/reel/CxYz123AbCd/\nhttps://www.instagram.com/p/AbCdEfGhIjK/\nhttps://www.instagram.com/someone/reel/LmNoPqRsTuV/',
    );
    assert(r.items.length === EXPECTED_INSTAGRAM_PLAYABLE, 'three instagram playable');
    assert(r.items[0]!.provider === 'instagram' && r.items[0]!.id === 'CxYz123AbCd', 'reel id');
    assert(r.items[1]!.provider === 'instagram' && r.items[1]!.id === 'AbCdEfGhIjK', 'p id');
    assert(r.items[2]!.author === 'someone' && r.items[2]!.id === 'LmNoPqRsTuV', 'user/reel author');
}

// mixed TikTok + Instagram list
{
    const r = parseLinkList('https://www.tiktok.com/@a/video/202020\nhttps://www.instagram.com/reel/MixEdClip01/');
    assert(r.items.length === 2, 'mixed list length');
    assert(r.items[0]!.provider === 'tiktok' && r.items[1]!.provider === 'instagram', 'mixed providers');
}

// Instagram short links skipped
{
    const r = parseLinkList('https://l.instagram.com/foo\nhttps://www.instagram.com/share/reel/xxxx/');
    assert(r.items.length === 0, 'ig short links not playable');
    assert(r.skipped.length === 2 && r.skipped.every((s) => s.reason === 'short-link'), 'ig short-link reasons');
}

// Instagram JSON export href blob
{
    const r = parseLinkList(
        '{"saved_saved_media":[{"string_list_data":[{"href":"https://www.instagram.com/reel/JsonCode01/"}]}]}',
    );
    assert(r.items.length === 1, 'json href parsed');
    assert(r.items[0]!.id === 'JsonCode01', 'json href id');
}

// Date: still stamps the next Instagram URL
{
    const r = parseLinkList('Date: 2026-03-01 12:00:00 UTC\nhttps://www.instagram.com/reel/DateStamp1/');
    assert(r.items[0]?.date === '2026-03-01 12:00:00 UTC', 'ig date attached');
}

// toScrollItem mapping + classification
{
    const item = toScrollItem(
        { id: '171717', url: 'https://www.tiktok.com/@u/video/171717', author: 'u' },
        0,
        SCROLL_TOTAL,
    );
    assert(item.videoUrl === 'https://www.tiktok.com/@u/video/171717', 'videoUrl set');
    assert(item.mediaType === 'Video', 'mediaType Video');
    assert(item.metaLine === '1 of 3', 'metaLine');
    assert(classifyScrollItem(item) === 'video', 'classifies as video');
}

{
    const named = toScrollItem(
        { id: '212121', url: 'https://www.tiktok.com/@cool/video/212121', author: 'cool', authorName: 'Cool User' },
        0,
        1,
    );
    assert(named.author === 'cool', 'handle passed through');
    assert(named.authorName === 'Cool User', 'display name passed through');
}

{
    const ig = toScrollItem(
        { id: 'CxYz123AbCd', url: 'https://www.instagram.com/reel/CxYz123AbCd/', provider: 'instagram' },
        0,
        1,
    );
    assert(classifyScrollItem(ig) === 'video', 'instagram classifies as video');
}

// no-author title fallback
{
    const item = toScrollItem({ id: '181818', url: 'https://www.tiktok.com/v/181818' }, 1, 2);
    assert(item.title === '', 'no-author title stays empty until oembed');
}

// export date lands in metaLine
{
    const item = toScrollItem(
        { id: '191919', url: 'https://www.tiktokv.com/share/video/191919/', date: '2026-06-07 01:25:56 UTC' },
        0,
        1,
    );
    assert(item.metaLine === '1 of 1 · 2026-06-07 01:25:56 UTC', 'date in metaLine');
    assert(item.originalUrl === 'https://www.tiktokv.com/share/video/191919/', 'original is imported share url');
    const posted = toScrollItem(
        {
            id: '191919',
            url: 'https://www.tiktokv.com/share/video/191919/',
            date: '2026-06-07 01:25:56 UTC',
            postedDate: '2024-12-19',
        },
        0,
        1,
    );
    assert(posted.metaLine === '1 of 1 · 2024-12-19', 'top line prefers posted date');
    assert(posted.date === '2024-12-19', 'overlay date is posted date');
}

// originalUrl keeps the imported link; pageUrl drives playback/navigation
{
    const item = toScrollItem(
        {
            id: '7463395292222672170',
            url: 'https://www.tiktokv.com/share/video/7463395292222672170/',
            pageUrl: 'https://www.tiktok.com/@ufo.phenom/video/7463395292222672170',
            author: 'ufo.phenom',
        },
        0,
        1,
    );
    assert(
        item.originalUrl === 'https://www.tiktokv.com/share/video/7463395292222672170/',
        'original keeps imported url',
    );
    assert(item.videoUrl === 'https://www.tiktok.com/@ufo.phenom/video/7463395292222672170', 'pageUrl for playback');
    assert(item.title === '@ufo.phenom', 'author title');
    assert(item.author === 'ufo.phenom', 'author field set');
}

// oembed caption is title
{
    const item = toScrollItem(
        {
            id: '202020',
            url: 'https://www.tiktok.com/@u/video/202020',
            author: 'u',
            title: 'a funny clip',
        },
        0,
        1,
    );
    assert(item.title === 'a funny clip', 'oembed caption is title');
    assert(item.author === 'u', 'author field set');
}

// oEmbed only the watched clip — no lookahead window
{
    assert(watchedOEmbedIndex(0, 10) === 0, 'first watched');
    assert(watchedOEmbedIndex(MID_WATCHED_INDEX, WATCHED_TOTAL) === MID_WATCHED_INDEX, 'mid watched only, not 5..7');
    assert(watchedOEmbedIndex(LAST_WATCHED_INDEX, WATCHED_TOTAL) === LAST_WATCHED_INDEX, 'last watched');
    assert(watchedOEmbedIndex(10, 10) === null, 'past end');
    assert(watchedOEmbedIndex(-1, 10) === null, 'negative');
    assert(watchedOEmbedIndex(0, 0) === null, 'empty list');
}

// player items payload: the fields TikTok's oEmbed stopped returning
{
    const id = '6718335390845095173';
    const info = playerInfoFromPayload(id, {
        items: [
            {
                author_info: { unique_id: 'scout2015', nickname: 'Scout, Suki & Stella' },
                desc: 'Scramble up ur name',
                create_time: 1734609730,
                video_info: {
                    origin_cover: { url_list: ['https://p16-common-sign.tiktokcdn-us.com/a.jpg'] },
                    cover: { url_list: ['https://p19-common-sign.tiktokcdn-us.com/b.jpg'] },
                },
            },
        ],
    });
    assert(info?.author === 'scout2015', 'player info handle');
    assert(info?.authorName === 'Scout, Suki & Stella', 'player info display name');
    assert(info?.title === 'Scramble up ur name', 'player info description');
    assert(info?.pageUrl === `https://www.tiktok.com/@scout2015/video/${id}`, 'player info page url');
    assert(info?.thumbnailUrl?.includes('p16-common-sign'), 'player info prefers origin cover');
    assert(info?.postedDate === '2024-12-19', 'player info posted date from create_time');
}

// postedDate bounds: millisecond epochs and out-of-range values carry no date
{
    const withCreateTime = (createTime: unknown): unknown => ({
        items: [{ desc: 'clip', create_time: createTime }],
    });
    assert(
        playerInfoFromPayload('1', withCreateTime('1734609730000'))?.postedDate === undefined,
        'ms epoch has no date',
    );
    assert(
        playerInfoFromPayload('1', withCreateTime('9999999999999'))?.postedDate === undefined,
        'over-max has no date',
    );
    assert(playerInfoFromPayload('1', withCreateTime('not-a-number'))?.postedDate === undefined, 'text has no date');
    assert(playerInfoFromPayload('1', withCreateTime('1734609730'))?.postedDate === '2024-12-19', 'seconds date kept');
}

// oEmbed partial (no date) merges with meta instead of returning early
{
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        const body = url.includes('/oembed?')
            ? { author_unique_id: 'alice', title: 'A clip' }
            : { items: [{ desc: 'meta desc', create_time: 1734609730, author_info: { unique_id: 'alice' } }] };
        return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    try {
        const info = await resolveTiktokOEmbed('1234567890');
        assert(info?.title === 'A clip', 'merge keeps oembed title');
        assert(info?.author === 'alice', 'merge keeps oembed author');
        assert(info?.postedDate === '2024-12-19', 'merge fills date from meta');
    } finally {
        globalThis.fetch = realFetch;
    }
}

// player payload shapes that carry nothing usable stay null
{
    assert(playerInfoFromPayload('1', null) === null, 'player info null payload');
    assert(playerInfoFromPayload('1', { items: [] }) === null, 'player info no items');
    assert(playerInfoFromPayload('1', { items: [{ desc: '' }] }) === null, 'player info blank desc');
    const unsafe = playerInfoFromPayload('1', {
        items: [{ video_info: { cover: { url_list: ['javascript:alert(1)'] } } }],
    });
    assert(unsafe === null, 'player info drops unsafe cover url');
}

// oEmbed with nothing usable falls through to the proxied player payload
{
    const realFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        const body = url.includes('/oembed?')
            ? { version: '1.0', type: 'video', html: '<iframe></iframe>' }
            : { items: [{ desc: 'fallback clip', author_info: { unique_id: 'u' } }] };
        return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    try {
        const info = await resolveTiktokOEmbed('1234567890');
        assert(info?.title === 'fallback clip', 'oembed miss falls back to player meta');
        assert(info?.author === 'u', 'fallback author');
        assert(calls.length === 2, 'one oembed then one meta call');
        assert(calls[1] === 'meta/1234567890', 'meta path is app-relative');
    } finally {
        globalThis.fetch = realFetch;
    }
}

// video page SSR payload: the player items API now answers empty, so the
// gateway proxies the watch page and the client reads its rehydration JSON
{
    const id = '7450092027154566446';
    const page = [
        '<html><head><script id="tiktok-environment" type="application/json">{}</script>',
        '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">',
        JSON.stringify({
            __DEFAULT_SCOPE__: {
                'webapp.video-detail': {
                    itemInfo: {
                        itemStruct: {
                            desc: 'answers the biggest #economics questions',
                            createTime: '1734609730',
                            author: { uniqueId: 'bloombergopinion', nickname: 'Bloomberg Opinion' },
                            video: {
                                cover: 'https://p19-common-sign.tiktokcdn-us.com/cover.jpg',
                                originCover: 'https://p16-common-sign.tiktokcdn-us.com/origin.jpg',
                            },
                        },
                    },
                },
            },
        }),
        '</script></head><body></body></html>',
    ].join('');
    const info = videoDetailInfoFromPage(id, page);
    assert(info?.author === 'bloombergopinion', 'page info handle');
    assert(info?.authorName === 'Bloomberg Opinion', 'page info display name');
    assert(info?.title === 'answers the biggest #economics questions', 'page info description');
    assert(info?.pageUrl === `https://www.tiktok.com/@bloombergopinion/video/${id}`, 'page info page url');
    assert(info?.thumbnailUrl?.includes('p16-common-sign'), 'page info prefers origin cover');
    assert(info?.postedDate === '2024-12-19', 'page info posted date from createTime');
    assert(videoDetailInfoFromPage(id, '<html>no payload</html>') === null, 'page info missing payload');
    assert(videoDetailInfoFromPage(id, '') === null, 'page info empty page');
}

// session persist / restore
{
    const session = {
        version: 1 as const,
        items: [
            {
                id: '1',
                url: 'https://www.tiktokv.com/share/video/1/',
                date: '2026-01-01',
                postedDate: '2024-12-19',
                thumbnailUrl: 'https://example.com/t.jpg',
            },
        ],
        skipped: [{ url: 'https://vm.tiktok.com/x/', reason: 'short-link' as const }],
        activeIndex: 12,
        maxSeen: 20,
    };
    const roundTrip = parseSession(serializeSession(session));
    assert(roundTrip !== null, 'session parses');
    assert(roundTrip?.items[0]!.id === '1', 'session item id');
    assert(roundTrip?.items[0]!.date === '2026-01-01', 'session date kept');
    assert(roundTrip?.items[0]!.postedDate === '2024-12-19', 'session posted date kept');
    assert(roundTrip?.items[0]!.thumbnailUrl === 'https://example.com/t.jpg', 'thumbnail kept');
    assert(roundTrip?.activeIndex === EXPECTED_SESSION_INDEX, 'session index');
    assert(roundTrip?.skipped[0]!.reason === 'short-link', 'session skipped');
    assert(parseSession(null) === null, 'empty session');
    assert(parseSession('{') === null, 'corrupt session');
    assert(parseSession('{"version":1,"items":[]}') === null, 'empty items rejected');
}

{
    const r = parseLinkList('javascript:alert(1)\nhttps://example.com/x');
    assert(r.items.length === 0, 'javascript and non-tiktok not playable');
}

// auto-advance preference persistence
{
    const data = new Map<string, string>();
    const storage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => {
            data.set(key, value);
        },
    };
    assert(loadAutoAdvance(storage) === false, 'auto-advance defaults off');
    saveAutoAdvance(true, storage);
    assert(data.get(AUTO_ADVANCE_KEY) === '1', 'auto-advance saved as 1');
    assert(loadAutoAdvance(storage) === true, 'auto-advance loads enabled');
    saveAutoAdvance(false, storage);
    assert(loadAutoAdvance(storage) === false, 'auto-advance loads disabled');
    assert(loadAutoAdvance(null) === false, 'auto-advance null storage defaults off');
}

// grid windowing: only visible rows render (no offscreen thumbnails)
// (imported lazily below to keep test-first readable)
{
    const { computeGridWindow } = await import('../src/services/grid-window');
    // empty
    {
        const w = computeGridWindow({ total: 0, columns: 3, rowHeight: 200, scrollTop: 0, viewportHeight: 600 });
        assert(w.start === 0 && w.end === 0, 'grid window empty');
        assert(w.padTop === 0 && w.padBottom === 0, 'grid window empty pads');
    }
    // small list fits in viewport
    {
        const w = computeGridWindow({ total: 6, columns: 3, rowHeight: 200, scrollTop: 0, viewportHeight: 600 });
        assert(w.start === 0 && w.end === 6, 'grid window small fits');
        assert(w.padTop === 0 && w.padBottom === 0, 'grid window small pads');
    }
    // scrolled into middle with overscan
    {
        // 100 items, 3 cols => 34 rows (ceil), rowHeight 200, viewport 400 (2 rows)
        // scrollTop 1000 => first visible row floor(1000/200)=5, last visible row ceil((1000+400)/200)-1=6
        // overscan 1 => rows 4..7 => indices 12..24
        const w = computeGridWindow({
            total: 100,
            columns: 3,
            rowHeight: 200,
            scrollTop: 1000,
            viewportHeight: 400,
            overscanRows: 1,
        });
        assert(w.start === 12, 'grid window middle start');
        assert(w.end === 24, 'grid window middle end');
        assert(w.padTop === 4 * 200, 'grid window middle padTop');
        assert(w.padBottom === (34 - 8) * 200, 'grid window middle padBottom');
    }
    // clamp to total
    {
        const w = computeGridWindow({
            total: 10,
            columns: 3,
            rowHeight: 200,
            scrollTop: 10000,
            viewportHeight: 400,
            overscanRows: 1,
        });
        assert(w.end === 10, 'grid window clamps end to total');
        assert(w.start <= w.end, 'grid window start <= end');
    }
    // bad inputs degrade safely
    {
        const w = computeGridWindow({
            total: 5,
            columns: 0,
            rowHeight: 0,
            scrollTop: -10,
            viewportHeight: 0,
            overscanRows: 2,
        });
        assert(w.start === 0 && w.end === 5, 'grid window bad inputs show all');
    }
}
console.log('smoke.ts: all assertions passed');

export {};
