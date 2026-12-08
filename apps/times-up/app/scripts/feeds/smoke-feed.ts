// Feed pipeline smoke: RSS/Atom parsing, sanitizer, URL schemes, OPML, ranking, interleave.
import {
    isFolder,
    parseFeedXml,
    parseOpml,
    safeHttpUrl,
    sanitizeHtml,
    stripHtml,
} from '../../src/services/feeds/parser';
import { linkSafety } from '../../src/services/html-safety';
import { interleaveArticles } from '../../src/packages/util/feed-mix';
import { readMinutes } from '../../src/packages/util/reading-time';
import type { Article } from '../../src/packages/core/types';
import {
    affinityBoostScore,
    contentEngagement,
    hotScore,
    normalizeLink,
    popularityScore,
    velocityBonus,
} from '../../src/services/discover/ranking';
import { firstImageUrl, imageCandidates } from '../../src/services/content/image';
import { assert } from '../smoke-assert';

const WORDS_FOR_TWO_MINUTES = 266;
const WORDS_FOR_ONE_MINUTE = 265;
const EMPTY_INPUT_PAGE_LIMIT = 5;
const SMALL_PAGE_LIMIT = 3;
const TOTAL_FEED_ARTICLES = 6;
const PAGE_LIMIT = 4;
const HOT_C1_SCORE = 15;
const HOT_B2_SCORE = 8;
const HOT_B1_SCORE = 20;
const HOT_A1_SCORE = 30;
const HOUR_MS = 3_600_000;
const DECAY_HOURS = 30;
const SYNDICATED_FEED_COUNT = 3;
const ONE_SECOND_MS = 1_000;
const HIGH_AFFINITY_SCORE = 99;
const EXPECTED_LONG_ARTICLE_MINUTES = 8;
const LONG_ARTICLE_WORD_COUNT = 1200;
const NINETY_SECOND_OFFSET_MS = 90_000;
const FORTY_FIVE_SECOND_OFFSET_MS = 45_000;
const EXPECTED_POPULARITY_CAPPED = 54;
const POPULARITY_COMMENT_INPUT = 200;
const EXPECTED_POPULARITY_THREE_FEEDS = 17;
const POPULARITY_FEED_COUNT_THREE = 3;
const EXPECTED_POPULARITY_TWO_FEEDS = 4;
const ATOM_COMMENT_COUNT = 7;
const PARSED_COMMENT_COUNT = 42;

const rss = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:slash="http://purl.org/rss/1.0/modules/slash/" xmlns:thr="http://purl.org/syndication/thread/1.0">
<channel>
  <title>Example Blog</title>
  <link>https://example.com</link>
  <item>
    <title>Hello World</title>
    <link>https://example.com/hello</link>
    <guid>https://example.com/hello</guid>
    <pubDate>Wed, 30 Jul 2025 10:00:00 GMT</pubDate>
    <dc:creator>Jane Doe</dc:creator>
    <slash:comments>42</slash:comments>
    <thr:total>42</thr:total>
    <description>&lt;p&gt;A &lt;b&gt;short&lt;/b&gt; summary&lt;/p&gt;</description>
    <content:encoded><![CDATA[<p>Full <b>content</b> here.</p><script>evil()</script>]]></content:encoded>
    <media:thumbnail xmlns:media="http://search.yahoo.com/mrss/" url="https://example.com/thumb.jpg"/>
  </item>
</channel>
</rss>`;

const parsed = parseFeedXml(rss, Date.now());
assert(parsed.title === 'Example Blog', 'rss title parsed');
assert(parsed.siteUrl === 'https://example.com', 'rss site url parsed');
assert(parsed.items.length === 1, 'rss item count');
assert(parsed.items[0]!.title === 'Hello World', 'item title');
assert(parsed.items[0]!.author === 'Jane Doe', 'item dc:creator author');
assert(parsed.items[0]!.comments === PARSED_COMMENT_COUNT, 'item slash:comments parsed');
assert(parsed.items[0]!.published === Date.parse('Wed, 30 Jul 2025 10:00:00 GMT'), 'item pubDate parsed');
assert(parsed.items[0]!.summary === 'A short summary', 'item summary stripped to text');
assert(parsed.items[0]!.content?.includes('<b>content</b>') ?? false, 'item content:encoded kept');
assert(parsed.items[0]!.media === 'https://example.com/thumb.jpg', 'media:thumbnail parsed');

const sanitized = sanitizeHtml('<p>ok</p><script>bad()</script><img src="x" onerror="bad()">');
assert(!sanitized.includes('<script'), 'sanitize removes script');
assert(!sanitized.includes('onerror'), 'sanitize removes on* attrs');

// ---- sanitizer allowlist + URL schemes ----
const sanitizedSafe = sanitizeHtml(
    '<p onclick="x()" style="color:red" class="y">ok <b>bold</b></p>' +
        '<a href="javascript:alert(1)">bad</a><a href="https://ok.example/x">good</a>' +
        '<img src="data:image/png;base64,AAA" alt="bad">' +
        '<img src="https://img.example/a.png" onerror="x()" width="10">' +
        '<svg><script>alert(1)</script></svg><unknown>keep me</unknown>',
);
assert(!sanitizedSafe.includes('javascript:'), 'sanitize strips javascript: hrefs');
assert(!sanitizedSafe.includes('onerror') && !sanitizedSafe.includes('onclick'), 'sanitize strips event handlers');
assert(
    !sanitizedSafe.includes('style=') && !sanitizedSafe.includes('class='),
    'sanitize strips style/class attributes',
);
assert(!sanitizedSafe.includes('data:image'), 'sanitize strips data: image urls');
const keptSafeLink = new URL('https://ok.example/x');
assert(sanitizedSafe.includes(`https://${keptSafeLink.host}${keptSafeLink.pathname}`), 'sanitize keeps safe links');
const keptImg = new URL('https://img.example/a.png');
assert(sanitizedSafe.includes(keptImg.href), 'sanitize keeps safe img src');
assert(sanitizedSafe.includes('<b>bold</b>'), 'sanitize keeps formatting tags');
assert(!sanitizedSafe.includes('<script'), 'sanitize drops script elements (incl. inside svg)');
assert(sanitizedSafe.includes('keep me'), 'sanitize unwraps unknown tags keeping their text');

assert(safeHttpUrl('https://example.com/a') === 'https://example.com/a', 'safeHttpUrl keeps https');
assert(safeHttpUrl('http://example.com/a') === 'http://example.com/a', 'safeHttpUrl keeps http');
assert(safeHttpUrl('javascript:alert(1)') === undefined, 'safeHttpUrl blocks javascript:');
assert(safeHttpUrl('data:text/html,x') === undefined, 'safeHttpUrl blocks data:');
assert(safeHttpUrl('//example.com/x') === undefined, 'safeHttpUrl blocks protocol-relative (no base)');

assert(linkSafety.safeUrl('javascript:alert(1)') === undefined, 'linkSafety blocks javascript:');
assert(linkSafety.safeUrl('data:text/html,x') === undefined, 'linkSafety blocks data:');
assert(linkSafety.safeUrl('//example.com/x') === undefined, 'linkSafety blocks protocol-relative');
assert(linkSafety.safeUrl('/relative/path') === undefined, 'linkSafety blocks relative urls');
assert(linkSafety.safeUrl('') === undefined, 'linkSafety blocks empty urls');
assert(linkSafety.safeUrl(undefined) === undefined, 'linkSafety blocks missing urls');
assert(
    linkSafety.safeUrl('HTTPS://Example.COM/A') === 'https://example.com/A',
    'linkSafety normalizes scheme and host case',
);
assert(linkSafety.domain('https://www.example.com/a') === 'example.com', 'linkSafety strips www from the domain');
assert(linkSafety.domain('not a url') === '', 'linkSafety domain is empty for invalid urls');
assert(linkSafety.domain(undefined) === '', 'linkSafety domain is empty when missing');
assert(linkSafety.strip('<p>hi</p> there') === 'hi there', 'linkSafety strips tags and collapses whitespace');
assert(linkSafety.strip('') === '', 'linkSafety strip handles empty input');
const linkSanitized = linkSafety.sanitize('<p>ok</p><script>bad()</script>');
assert(linkSanitized.includes('ok'), 'linkSafety sanitize keeps safe markup');
assert(!linkSanitized.includes('<script'), 'linkSafety sanitize drops script elements');

// ---- non-feed documents rejected ----
let threw = false;
try {
    parseFeedXml('<html><body><p>not a feed</p></body></html>', Date.now());
} catch {
    threw = true;
}
assert(threw, 'parseFeedXml rejects HTML documents');
const minimal = parseFeedXml(
    '<?xml version="1.0"?><rss version="2.0"><channel><title>Minimal</title></channel></rss>',
    0,
);
assert(minimal.title === 'Minimal', 'parseFeedXml accepts minimal rss');

// ---- anonymous items without guid/link key off published+title (legacy-compatible) ----
const anon = parseFeedXml(
    `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>` +
        `<item><title>Same</title><pubDate>Wed, 30 Jul 2025 10:00:00 GMT</pubDate><description>first</description></item>` +
        `<item><title>Same</title><pubDate>Wed, 30 Jul 2025 10:00:00 GMT</pubDate><description>second</description></item>` +
        `</channel></rss>`,
    0,
);
assert(anon.items[0]!.guid === anon.items[1]!.guid, 'identical anonymous items dedupe to the same guid');
assert(
    anon.items[0]!.guid === `${Date.parse('Wed, 30 Jul 2025 10:00:00 GMT')}-t`,
    'anonymous guid keeps the historic published-channelTitle format',
);

const unsafeLink = parseFeedXml(
    '<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>' +
        '<item><title>x</title><link>javascript:alert(1)</link></item></channel></rss>',
    0,
);
assert(unsafeLink.items[0]!.link === undefined, 'unsafe item links are dropped at parse time');

const atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:thr="http://purl.org/syndication/thread/1.0">
  <title>Atom Blog</title>
  <link href="https://atom.example"/>
  <entry>
    <title>Post One</title>
    <id>tag:atom.example,2025:1</id>
    <link rel="alternate" href="https://atom.example/1"/>
    <updated>2025-07-31T08:30:00Z</updated>
    <author><name>Bob</name></author>
    <summary>Atom summary</summary>
    <thr:total>7</thr:total>
    <content type="html"><![CDATA[<p>Atom content</p>]]></content>
  </entry>
</feed>`;

const atomParsed = parseFeedXml(atom, Date.now());
assert(atomParsed.title === 'Atom Blog', 'atom title parsed');
assert(atomParsed.items[0]!.guid === 'tag:atom.example,2025:1', 'atom entry id');
assert(atomParsed.items[0]!.author === 'Bob', 'atom author');
assert(atomParsed.items[0]!.comments === ATOM_COMMENT_COUNT, 'atom thr:total parsed');
assert(atomParsed.items[0]!.content?.includes('Atom content') ?? false, 'atom content');
assert(atomParsed.items[0]!.published === Date.parse('2025-07-31T08:30:00Z'), 'atom updated parsed');

// ---- ranking ----
assert(
    normalizeLink('https://www.Example.com/news/story/?utm_source=rss&utm_medium=feed&id=7') ===
        'example.com/news/story?id=7',
    'normalizeLink strips www, utm params',
);
assert(
    normalizeLink('http://example.com/news/') === 'example.com/news',
    'normalizeLink normalizes protocol/trailing slash',
);
assert(normalizeLink('https://example.com') === 'example.com', 'normalizeLink keeps bare host');

assert(popularityScore(1, 0) === 1, 'popularity base 1');
assert(popularityScore(2, 0) === EXPECTED_POPULARITY_TWO_FEEDS, 'popularity adds 3 per extra feed');
assert(
    popularityScore(POPULARITY_FEED_COUNT_THREE, 10) === EXPECTED_POPULARITY_THREE_FEEDS,
    'popularity combines syndication + comments',
);
assert(popularityScore(2, POPULARITY_COMMENT_INPUT) === EXPECTED_POPULARITY_CAPPED, 'popularity caps comments at 50');

const t = Date.parse('2025-07-31T08:30:00Z');
assert(hotScore(1, 0, t) < hotScore(1, 0, t + FORTY_FIVE_SECOND_OFFSET_MS), 'newer article ranks hotter');
assert(hotScore(1, 0, t) < hotScore(10, 0, t), 'higher popularity ranks hotter at same age');
assert(
    hotScore(1, 0, t + NINETY_SECOND_OFFSET_MS) < hotScore(10, 0, t),
    '10x popularity offsets ~1 day age (hot gravity)',
);
assert(hotScore(1, 10, t) > hotScore(1, 0, t + NINETY_SECOND_OFFSET_MS), 'engagement offsets ~1 day of age');
assert(Number.isFinite(hotScore(1, 0, 0)), 'hotScore finite for very old article');

assert(
    contentEngagement({
        title: 'BREAKING: Top 5 Live!',
        content: '<p>' + 'word '.repeat(LONG_ARTICLE_WORD_COUNT) + '</p>',
    }) >= EXPECTED_LONG_ARTICLE_MINUTES,
    'contentEngagement rewards media-less rich story',
);
assert(contentEngagement({ title: 'Quiet title' }) === 0, 'contentEngagement floor is 0');
assert(affinityBoostScore(0) === 0, 'affinityBoostScore 0 for no affinity');
assert(affinityBoostScore(HIGH_AFFINITY_SCORE) > affinityBoostScore(0), 'affinityBoostScore grows with affinity');
assert(velocityBonus(0, ONE_SECOND_MS) === 0, 'velocityBonus 0 when not syndicated');
assert(velocityBonus(SYNDICATED_FEED_COUNT, HOUR_MS) > 0, 'velocityBonus rewards fresh spread');
assert(velocityBonus(SYNDICATED_FEED_COUNT, DECAY_HOURS * HOUR_MS) === 0, 'velocityBonus decays after a day');

const opml = `<?xml version="1.0"?>
<opml version="2.0">
<body>
  <outline text="Tech">
    <outline type="rss" text="HN" xmlUrl="https://news.ycombinator.com/rss"/>
    <outline type="rss" text="Verge" xmlUrl="https://www.theverge.com/rss/index.xml" htmlUrl="https://www.theverge.com/"/>
  </outline>
  <outline type="rss" text="Standalone" xmlUrl="https://example.com/feed"/>
</body>
</opml>`;

const opmlNodes = parseOpml(opml);
assert(opmlNodes.length === 2, 'opml top-level count');
const tech = opmlNodes[0]!;
assert(isFolder(tech) && tech.title === 'Tech', 'opml folder detected');
assert(isFolder(tech) && tech.children.length === 2, 'opml folder children');
const standalone = opmlNodes[1]!;
assert(!isFolder(standalone) && standalone.xmlUrl === 'https://example.com/feed', 'opml top-level source');
assert(stripHtml('<p>a&nbsp;b</p>') === 'a b', 'stripHtml collapses whitespace');
assert(
    firstImageUrl('<p>text</p><img src="https://img.example/1.jpg" alt="x">') === 'https://img.example/1.jpg',
    'firstImageUrl finds first img',
);
assert(
    firstImageUrl('<img src="data:image/gif;base64,xxx" data-src="https://img.example/lazy.jpg">') ===
        'https://img.example/lazy.jpg',
    'firstImageUrl prefers data-src for lazy-loading images',
);
assert(
    firstImageUrl('<img srcset="https://img.example/small.jpg 480w, https://img.example/large.jpg 1200w">') ===
        'https://img.example/large.jpg',
    'firstImageUrl reads srcset',
);
assert(firstImageUrl('<p>no image</p>') === undefined, 'firstImageUrl returns undefined without img');
assert(firstImageUrl('<img src="data:image/gif;base64,xxx">') === undefined, 'firstImageUrl rejects data: urls');
assert(
    firstImageUrl('<img src="https://img.example/photo-150x150.jpg">') === 'https://img.example/photo-150x150.jpg',
    'firstImageUrl keeps the feed-provided URL so lazy-img can try a fallback',
);
assert(
    JSON.stringify(imageCandidates('https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')) ===
        JSON.stringify(['https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg']),
    'imageCandidates returns the feed URL only (no speculative poster guesses)',
);
assert(
    JSON.stringify(imageCandidates('https://img.example/photo-300x200.jpg?token=abc')) ===
        JSON.stringify(['https://img.example/photo-300x200.jpg?token=abc']),
    'imageCandidates does not guess unsized siblings (scroll-time 404s)',
);

// ---- video headers (click-to-play facade over sharp posters) ----
const {
    parseYouTubeId,
    parseVimeoId,
    parseDailymotionId,
    parseTikTokId,
    parseTwitch,
    parseRumbleId,
    parseVideo,
    youtubeThumbs,
    youtubeEmbedUrl,
    youtubeWatchUrl,
    watchUrlFor,
    resolveEmbedUrl,
} = await import('../../src/services/content/video.js');
assert(
    parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ') === 'dQw4w9WgXcQ',
    'parseYouTubeId reads watch urls',
);
assert(parseYouTubeId('https://youtu.be/dQw4w9WgXcQ') === 'dQw4w9WgXcQ', 'parseYouTubeId reads youtu.be urls');
assert(
    parseYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ') === 'dQw4w9WgXcQ',
    'parseYouTubeId reads shorts urls',
);
assert(
    parseYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ') === 'dQw4w9WgXcQ',
    'parseYouTubeId reads embed urls',
);
assert(parseYouTubeId('https://example.com/article') === undefined, 'parseYouTubeId rejects plain links');
assert(parseVimeoId('https://vimeo.com/123456789') === '123456789', 'parseVimeoId reads vimeo urls');
assert(
    youtubeThumbs('dQw4w9WgXcQ')[0] === 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'youtube posters start at hqdefault (exists for every public video)',
);
assert(
    youtubeThumbs('dQw4w9WgXcQ')[1] === 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
    'youtube posters end at the guaranteed mq fallback',
);
assert(
    youtubeEmbedUrl('dQw4w9WgXcQ').startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'),
    'youtube embeds use nocookie',
);
assert(parseVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.provider === 'youtube', 'parseVideo finds youtube');
assert(parseVideo('https://vimeo.com/123456789')?.provider === 'vimeo', 'parseVideo finds vimeo');
assert(
    parseDailymotionId('https://www.dailymotion.com/video/x8abc12') === 'x8abc12',
    'parseDailymotionId reads watch urls',
);
assert(parseDailymotionId('https://dai.ly/x8abc12') === 'x8abc12', 'parseDailymotionId reads short urls');
assert(
    parseTikTokId('https://www.tiktok.com/@user/video/1234567890123456789') === '1234567890123456789',
    'parseTikTokId reads watch urls',
);
assert(parseTwitch('https://www.twitch.tv/videos/123456789')?.id === '123456789', 'parseTwitch reads video urls');
assert(parseTwitch('https://clips.twitch.tv/SlugHere-abc123')?.clip === true, 'parseTwitch reads clip urls');
assert(parseRumbleId('https://rumble.com/v6abc12-title.html') === 'v6abc12', 'parseRumbleId reads watch urls');
assert(
    parseVideo('https://www.dailymotion.com/video/x8abc12')?.provider === 'dailymotion',
    'parseVideo finds dailymotion',
);
assert(parseVideo('https://rumble.com/v6abc12-title.html')?.provider === 'rumble', 'parseVideo finds rumble');
assert(
    resolveEmbedUrl(parseVideo('https://www.twitch.tv/videos/123456789')!, 'example.com').includes(
        'parent=example.com',
    ),
    'twitch embeds carry the serving parent',
);
assert(parseVideo('https://example.com/clip.mp4')?.provider === 'direct', 'parseVideo finds direct video files');
assert(parseVideo('https://example.com/article') === undefined, 'parseVideo rejects plain links');

// ---- preview links (cover art opens the watch page, the embed plays inline) ----
assert(
    youtubeWatchUrl('dQw4w9WgXcQ') === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'youtubeWatchUrl builds the canonical watch page',
);
assert(
    watchUrlFor(parseVideo('https://youtu.be/dQw4w9WgXcQ')!, 'https://youtu.be/dQw4w9WgXcQ') ===
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'preview link normalizes youtu.be to the watch page',
);
assert(
    watchUrlFor(parseVideo('https://www.youtube.com/shorts/dQw4w9WgXcQ')!, undefined) ===
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'preview link normalizes shorts to the watch page',
);
assert(
    watchUrlFor(parseVideo('https://vimeo.com/123456789')!, 'https://vimeo.com/123456789') ===
        'https://vimeo.com/123456789',
    'preview link keeps the vimeo page',
);
assert(
    watchUrlFor(parseVideo('https://example.com/clip.mp4')!, undefined) === 'https://example.com/clip.mp4',
    'preview link for direct files is the file itself',
);
assert(
    watchUrlFor(parseVideo('https://www.twitch.tv/videos/123456789')!, undefined) ===
        'https://www.twitch.tv/videos/123456789',
    'preview link rebuilds twitch video pages',
);
assert(
    watchUrlFor(parseVideo('https://clips.twitch.tv/SlugHere-abc123')!, 'https://clips.twitch.tv/SlugHere-abc123') ===
        'https://clips.twitch.tv/SlugHere-abc123',
    'preview link falls back to the article link when no page is rebuildable',
);

// ---- interleave (diverse hot pages) ----
const hotArticle = (id: string, hot: number): Article => ({
    id,
    feedId: 'f',
    guid: id,
    title: id,
    published: 0,
    fetchedAt: 0,
    read: 0,
    starred: false,
    popularity: 1,
    hot,
});
const feedA = [hotArticle('a1', HOT_A1_SCORE), hotArticle('a2', 10), hotArticle('a3', 2)];
const feedB = [hotArticle('b1', HOT_B1_SCORE), hotArticle('b2', HOT_B2_SCORE)];
const feedC = [hotArticle('c1', HOT_C1_SCORE)];
const mixed = interleaveArticles([feedA, feedB, feedC], PAGE_LIMIT);
assert(mixed.length === PAGE_LIMIT, 'interleave fills the page');
assert(mixed[0]!.id === 'a1', 'interleave starts with the hottest story');
assert(mixed.map((a) => a.id).join(',') === 'a1,b1,c1,a2', 'interleave alternates feeds (a1,b1,c1,a2)');
assert(
    interleaveArticles([feedA, feedB, feedC], 10).length === TOTAL_FEED_ARTICLES,
    'interleave returns everything when limit is large',
);
assert(
    interleaveArticles([[], feedB], SMALL_PAGE_LIMIT)
        .map((a) => a.id)
        .join(',') === 'b1,b2',
    'interleave skips empty feeds',
);
assert(interleaveArticles([feedA], 1)[0]!.id === 'a1', 'interleave with one feed returns its top');
assert(interleaveArticles([], EMPTY_INPUT_PAGE_LIMIT).length === 0, 'interleave empty input returns empty');

// ---- read time estimates at 265wpm, rounded up ----
assert(
    readMinutes('<p>' + 'word '.repeat(WORDS_FOR_ONE_MINUTE) + '</p>') === 1,
    'a 265-word article reads as one minute',
);
assert(readMinutes('<p>' + 'word '.repeat(WORDS_FOR_TWO_MINUTES) + '</p>') === 2, 'read time rounds up');
assert(readMinutes('<p>hi</p>') === 1, 'a short article still takes a minute');
assert(readMinutes(undefined, 'short summary') === 1, 'read time falls back to the summary');
assert(readMinutes() === 0, 'nothing to read estimates zero minutes');
assert(readMinutes('<p></p>', '') === 0, 'empty markup estimates zero minutes');
