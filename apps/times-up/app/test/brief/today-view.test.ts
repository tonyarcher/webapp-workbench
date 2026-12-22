import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { buildTodaySections } from '../../src/services/brief/today';
import type { Article, Feed, Folder } from '../../src/packages/core/types';

const MAX_ARTICLES_PER_SECTION = 5;
const B1_ARTICLE_ORDER = 4;
const A2_ARTICLE_ORDER = 9;
const A1_ARTICLE_ORDER = 5;
const A1_ARTICLE_READ_COUNT = 3;
const HOT_TOP = 9;
const HOT_MID = 2;
const HOT_LOW = 1;
const ORDER_TOP = 3;
const ORDER_MID = 2;
const ORDER_LOW = 1;

const folderA: Folder = { id: 'fa', title: 'World', createdAt: 1 };
const folderB: Folder = { id: 'fb', title: 'Tech', createdAt: 2 };
const feedA: Feed = {
    id: 'feeda',
    title: 'Reuters',
    url: 'https://example.com/a',
    folderIds: ['fa'],
    unread: 0,
    addedAt: 1,
};
const feedB: Feed = {
    id: 'feedb',
    title: 'The Verge',
    url: 'https://example.com/b',
    folderIds: ['fb'],
    unread: 0,
    addedAt: 1,
};

function article(id: string, feedId: string, hot: number, published: number): Article {
    return {
        id,
        feedId,
        guid: id,
        title: `Story ${id}`,
        read: 0,
        starred: false,
        popularity: 0,
        hot,
        published,
        fetchedAt: published,
    };
}

describe('today sections', () => {
    it('groups by folder in sidebar order with a per-folder cap', () => {
        const articles = [
            article('a1', 'feeda', A1_ARTICLE_ORDER, A1_ARTICLE_READ_COUNT),
            article('a2', 'feeda', A2_ARTICLE_ORDER, 2),
            article('a3', 'feeda', HOT_LOW, ORDER_LOW),
            article('b1', 'feedb', B1_ARTICLE_ORDER, 2),
        ];
        const sections = buildTodaySections(articles, [feedA, feedB], [folderA, folderB], [], 2);

        expect(sections.map((s) => s.folder.title)).to.deep.equal(['World', 'Tech']);
        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a2', 'a1']);
        expect(sections[1]!.articles.map((a) => a.id)).to.deep.equal(['b1']);
    });

    it('drops excluded folders and read articles when unread-only', () => {
        const articles = [
            article('a1', 'feeda', A1_ARTICLE_ORDER, 2),
            { ...article('a2', 'feeda', A2_ARTICLE_ORDER, 1), read: 1 as const },
            article('b1', 'feedb', B1_ARTICLE_ORDER, 1),
        ];
        const sections = buildTodaySections(
            articles,
            [feedA, feedB],
            [folderA, folderB],
            ['fb'],
            MAX_ARTICLES_PER_SECTION,
            true,
        );

        expect(sections.length).to.equal(1);
        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a1']);
    });

    it('omits folders with no articles', () => {
        const sections = buildTodaySections(
            [article('b1', 'feedb', B1_ARTICLE_ORDER, 1)],
            [feedA, feedB],
            [folderA, folderB],
            [],
            MAX_ARTICLES_PER_SECTION,
        );

        expect(sections.map((s) => s.folder.title)).to.deep.equal(['Tech']);
    });

    it('puts interesting articles first when interestingFirst is enabled', () => {
        const hotPlain = article('a1', 'feeda', HOT_TOP, ORDER_TOP);
        const interesting = {
            ...article('a2', 'feeda', HOT_MID, ORDER_MID),
            scores: { worthy: 0.8, interest: 0.9, popularityOutlook: 0.5, readability: 0.7 },
        };
        const starred = { ...article('a3', 'feeda', HOT_LOW, ORDER_LOW), starred: true };
        const sections = buildTodaySections(
            [hotPlain, interesting, starred],
            [feedA],
            [folderA],
            [],
            MAX_ARTICLES_PER_SECTION,
            false,
            true,
        );

        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a2', 'a3', 'a1']);
    });

    it('keeps hot ordering when interestingFirst is disabled', () => {
        const hotPlain = article('a1', 'feeda', HOT_TOP, ORDER_TOP);
        const interesting = {
            ...article('a2', 'feeda', HOT_MID, ORDER_MID),
            scores: { worthy: 0.8, interest: 0.9, popularityOutlook: 0.5, readability: 0.7 },
        };
        const sections = buildTodaySections(
            [hotPlain, interesting],
            [feedA],
            [folderA],
            [],
            MAX_ARTICLES_PER_SECTION,
            false,
            false,
        );

        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a1', 'a2']);
    });
});
