// ArticleBuilder characterization: assembled output must match the free-function
// pipeline it replaced (ids, body, and scores) for representative fixtures.
import { ArticleBuilder, engagementFor } from '../../src/services/syncing/build/article-builder';
import { buildItemsAndBumps } from '../../src/services/syncing/sync';
import { hotScore, popularityScore, velocityBonus } from '../../src/services/discover/ranking';
import type { Article, Feed, ParsedItem } from '../../src/packages/core/types';
import { assert } from '../smoke-assert';

const FEED_ID = 'feed1';
const PUBLISHED_1 = 1700000000000;
const PUBLISHED_2 = 1700001000000;
const PUBLISHED_3 = 1700002000000;
const NOW = 1700003000000;
const FEED_AFFINITY = 2;
const DOMAIN_AFFINITY = 3;
const AUTHOR_AFFINITY = 4;
const COMMENTS_1 = 5;
const EXPECTED_POPULARITY_1 = 6;
const EXPECTED_POPULARITY_MIN = 1;
const EXPECTED_ENGAGEMENT_1 = 4.5;
const EXPECTED_ENGAGEMENT_2 = 2.715681882079494;
const EXPECTED_ENGAGEMENT_3 = 0.7156818820794937;
const EXPECTED_ITEM_COUNT = 3;

const item1: ParsedItem = {
    guid: 'g1',
    title: 'First',
    link: 'https://www.example.com/story/?utm_source=x#frag',
    author: 'Ann',
    summary: 'Sum',
    content: '<p>Hi</p>',
    media: 'https://img.example.com/a.jpg',
    comments: COMMENTS_1,
    published: PUBLISHED_1,
};
const item2: ParsedItem = {
    guid: 'g2',
    title: 'Second',
    link: 'https://blog.example.org/post',
    content: '<img src="https://img.example.com/b.jpg"> text',
    media: 'https://img.example.com/b.jpg',
    published: PUBLISHED_2,
};
const item3: ParsedItem = { guid: 'g3', title: 'Third', published: PUBLISHED_3 };

const affMap = new Map([
    ['aff:feed:feed1', FEED_AFFINITY],
    ['aff:domain:example.com', DOMAIN_AFFINITY],
    ['aff:author:ann', AUTHOR_AFFINITY],
]);

function build(item: ParsedItem, popularity: number): Article {
    const velocity = velocityBonus(0, undefined);
    const engagement = engagementFor(item, FEED_AFFINITY, affMap, velocity);
    return new ArticleBuilder(FEED_ID, item, popularity, engagement).withMedia().build();
}

const first = build(item1, popularityScore(1, COMMENTS_1));
assert(first.id === 'feed1:g1', 'builder ids join feed and guid');
assert(first.feedId === FEED_ID && first.guid === 'g1', 'builder keeps feedId and guid');
assert(first.normLink === 'example.com/story', 'builder normalizes the link');
assert(
    first.content === '<img src="https://img.example.com/a.jpg" alt=""><p>Hi</p>',
    'builder prepends media missing from the body',
);
assert(first.title === 'First' && first.author === 'Ann' && first.summary === 'Sum', 'builder copies body fields');
assert(first.comments === COMMENTS_1 && first.published === PUBLISHED_1, 'builder keeps comments and published');
assert(first.popularity === EXPECTED_POPULARITY_1, 'builder popularity matches the old pipeline');
assert(first.engagement === EXPECTED_ENGAGEMENT_1, 'builder engagement matches the old pipeline');
assert(first.hot === hotScore(first.popularity, first.engagement, PUBLISHED_1), 'builder hot score matches');
assert(first.read === 0 && first.starred === false, 'builder starts unread and unstarred');
assert(typeof first.fetchedAt === 'number' && first.fetchedAt > 0, 'builder stamps fetchedAt');

const second = build(item2, popularityScore(1, 0));
assert(second.content === item2.content, 'builder does not prepend media already in the body');
assert(second.normLink === 'blog.example.org/post', 'builder keeps a clean link normalized');
assert(second.popularity === EXPECTED_POPULARITY_MIN, 'builder minimum popularity matches');
assert(second.engagement === EXPECTED_ENGAGEMENT_2, 'builder second engagement matches the old pipeline');

const third = build(item3, popularityScore(1, 0));
assert(third.content === undefined && third.normLink === undefined, 'builder handles a bare item');
assert(third.engagement === EXPECTED_ENGAGEMENT_3, 'builder bare engagement matches the old pipeline');

const parsed = { title: 'Feed', items: [item1, item2, item3] };
const feed = { id: FEED_ID } as unknown as Feed;
const piped = await buildItemsAndBumps(parsed, feed, new Map(), affMap, FEED_AFFINITY, NOW, async () => undefined);
assert(piped.items.length === EXPECTED_ITEM_COUNT, 'pipeline builds every item');
assert(piped.items[0]?.content === first.content, 'pipeline assembly matches the builder');
assert(piped.items[0]?.hot === first.hot, 'pipeline hot score matches the builder');
assert(piped.items[2]?.engagement === third.engagement, 'pipeline bare engagement matches the builder');

console.log('smoke-article-builder: ok');
