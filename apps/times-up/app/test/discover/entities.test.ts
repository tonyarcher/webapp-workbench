import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { parseDossier, parseEntitiesIndex, type EntityIndexEntry } from '../../src/services/api/discover/api-entities';
import { entitySections } from '../../src/web-components/entities-view/entities-view';
import { monthBarPercents } from '../../src/web-components/dossier-view/dossier-view';

const EXPECTED_PERCENT_100 = 100;
const EXPECTED_PERCENT_50 = 50;
const EXPECTED_PERCENT_25 = 25;
const MAX_MONTH_COUNT = 4;
const OPEN_QUESTION_ID_42 = 42;

function entry(key: string, kind: string, muted = false): EntityIndexEntry {
    return {
        key,
        kind,
        label: key.split(':')[1] ?? key,
        mentionCount: 5,
        sourceCount: 2,
        firstSeen: 1000,
        lastSeen: 9000,
        muted,
    };
}

describe('parseEntitiesIndex', () => {
    it('parses entries and drops malformed ones', () => {
        const parsed = parseEntitiesIndex({
            entities: [
                {
                    key: 'author:Ada',
                    kind: 'author',
                    label: 'Ada',
                    mentionCount: 7,
                    sourceCount: 2,
                    firstSeen: 1,
                    lastSeen: 9,
                    muted: true,
                },
                { bad: true },
            ],
        });
        expect(parsed.length).to.equal(1);
        expect(parsed[0]?.muted).to.equal(true);
    });

    it('returns empty for non-array payloads', () => {
        expect(parseEntitiesIndex({})).to.deep.equal([]);
    });
});

describe('parseDossier', () => {
    it('parses months, related, and questions', () => {
        const parsed = parseDossier({
            key: 'author:Ada',
            kind: 'author',
            label: 'Ada',
            mentionCount: 3,
            sourceCount: 2,
            firstSeen: 1,
            lastSeen: 9,
            muted: false,
            keyStories: [{ articleId: 'a1', title: 'T1', publishedAt: 5 }],
            recentMentions: [],
            mentionsByMonth: [{ month: '2026-11', count: 1 }, { nope: true }],
            related: [{ key: 'topic:batteries', kind: 'topic', label: 'batteries', count: 4 }],
            openQuestions: ['What happens next with x?', OPEN_QUESTION_ID_42],
        });
        expect(parsed?.mentionsByMonth.length).to.equal(1);
        expect(parsed?.related[0]?.key).to.equal('topic:batteries');
        expect(parsed?.openQuestions).to.deep.equal(['What happens next with x?']);
    });

    it('returns null without key and label', () => {
        expect(parseDossier({ keyStories: [] })).to.equal(null);
    });
});

describe('entitySections', () => {
    it('groups authors, topics, and muted separately', () => {
        const sections = entitySections([
            entry('author:Ada', 'author'),
            entry('topic:batteries', 'topic'),
            entry('author:Quiet', 'author', true),
        ]);
        expect(sections.map((s) => s.heading)).to.deep.equal(['Authors', 'Topics', 'Muted']);
        expect(sections[2]?.entries[0]?.key).to.equal('author:Quiet');
    });
});

describe('monthBarPercents', () => {
    it('scales to the max month and handles empty input', () => {
        expect(monthBarPercents([1, 2, MAX_MONTH_COUNT])).to.deep.equal([
            EXPECTED_PERCENT_25,
            EXPECTED_PERCENT_50,
            EXPECTED_PERCENT_100,
        ]);
        expect(monthBarPercents([])).to.deep.equal([]);
    });
});
