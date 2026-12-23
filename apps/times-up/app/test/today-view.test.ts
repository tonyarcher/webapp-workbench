import './test-setup';
import { expect } from '@esm-bundle/chai';
import type { Article, Feed, Folder } from '../src/packages/core/types';
import { buildTodaySections } from '../src/services/brief/today';

// Named so the lint's magic-number rule stays quiet about fixture ranks.
const PER_FOLDER_CAP = 5;
const PER_FOLDER_CAP_TWO = 2;
const HOT_TOP = 9;
const HOT_HIGH = 5;
const HOT_MID = 4;
const HOT_LOW = 2;
const PUBLISHED = { older: 1, middle: 2, newer: 3 } as const;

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
            article('a1', 'feeda', HOT_HIGH, PUBLISHED.newer),
            article('a2', 'feeda', HOT_TOP, PUBLISHED.middle),
            article('a3', 'feeda', 1, 1),
            article('b1', 'feedb', HOT_MID, PUBLISHED.middle),
        ];
        const sections = buildTodaySections(articles, [feedA, feedB], [folderA, folderB], [], PER_FOLDER_CAP_TWO);

        expect(sections.map((s) => s.folder.title)).to.deep.equal(['World', 'Tech']);
        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a2', 'a1']);
        expect(sections[1]!.articles.map((a) => a.id)).to.deep.equal(['b1']);
    });

    it('drops excluded folders and read articles when unread-only', () => {
        const articles = [
            article('a1', 'feeda', HOT_HIGH, PUBLISHED.middle),
            { ...article('a2', 'feeda', HOT_TOP, PUBLISHED.older), read: 1 as const },
            article('b1', 'feedb', HOT_MID, PUBLISHED.older),
        ];
        const sections = buildTodaySections(articles, [feedA, feedB], [folderA, folderB], ['fb'], PER_FOLDER_CAP, true);

        expect(sections.length).to.equal(1);
        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a1']);
    });

    it('omits folders with no articles', () => {
        const sections = buildTodaySections(
            [article('b1', 'feedb', HOT_MID, PUBLISHED.older)],
            [feedA, feedB],
            [folderA, folderB],
            [],
            PER_FOLDER_CAP,
        );

        expect(sections.map((s) => s.folder.title)).to.deep.equal(['Tech']);
    });

    it('puts interesting articles first when interestingFirst is enabled', () => {
        const hotPlain = article('a1', 'feeda', HOT_TOP, PUBLISHED.newer);
        const interesting = {
            ...article('a2', 'feeda', HOT_LOW, PUBLISHED.middle),
            scores: { worthy: 0.8, interest: 0.9, popularityOutlook: 0.5, readability: 0.7 },
        };
        const starred = { ...article('a3', 'feeda', 1, 1), starred: true };
        const sections = buildTodaySections(
            [hotPlain, interesting, starred],
            [feedA],
            [folderA],
            [],
            PER_FOLDER_CAP,
            false,
            true,
        );

        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a2', 'a3', 'a1']);
    });

    it('keeps hot ordering when interestingFirst is disabled', () => {
        const hotPlain = article('a1', 'feeda', HOT_TOP, PUBLISHED.newer);
        const interesting = {
            ...article('a2', 'feeda', HOT_LOW, PUBLISHED.middle),
            scores: { worthy: 0.8, interest: 0.9, popularityOutlook: 0.5, readability: 0.7 },
        };
        const sections = buildTodaySections(
            [hotPlain, interesting],
            [feedA],
            [folderA],
            [],
            PER_FOLDER_CAP,
            false,
            false,
        );

        expect(sections[0]!.articles.map((a) => a.id)).to.deep.equal(['a1', 'a2']);
    });
});
