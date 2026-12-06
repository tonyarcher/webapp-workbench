import './test-setup';
import { expect } from '@esm-bundle/chai';
import { parsePrimer, parseStoryline, type StorylineEntry } from '../src/services/api-clusters';
import { buildPrimerCard } from '../src/web-components/storyline-view/storyline-view';
import { groupEntriesByDay } from '../src/web-components/storyline-view/storyline-view';

function entry(articleId: string, publishedAt: number): StorylineEntry {
    return { articleId, title: `Title ${articleId}`, feedId: 'feed-1', publishedAt, origin: articleId === 'a1' };
}

describe('parseStoryline', () => {
    it('parses cluster, timeline, and stands-now', () => {
        const parsed = parseStoryline({
            cluster: {
                id: 'topic:1',
                label: 'battery grid',
                memberCount: 42,
                growthRate: 0.5,
                firstSeen: 1000,
                lastSeen: 9000,
            },
            totalMembers: 42,
            timeline: [
                { articleId: 'a1', title: 'First', feedId: 'f1', publishedAt: 1000, origin: true, key: true },
                { bad: true },
            ],
            standsNow: {
                latestAt: 9000,
                sourceCount: 3,
                recent: [{ articleId: 'a9', title: 'Latest', publishedAt: 9000 }],
            },
        });
        expect(parsed?.cluster.id).to.equal('topic:1');
        expect(parsed?.timeline.length).to.equal(1);
        expect(parsed?.timeline[0]?.origin).to.equal(true);
        expect(parsed?.standsNow?.recent[0]?.articleId).to.equal('a9');
    });

    it('returns null without a valid cluster', () => {
        expect(parseStoryline({ timeline: [] })).to.equal(null);
        expect(parseStoryline(null)).to.equal(null);
    });
});

describe('groupEntriesByDay', () => {
    it('groups consecutive UTC days in order', () => {
        const day1 = Date.parse('2026-12-01T10:00:00Z');
        const days = groupEntriesByDay([
            entry('a1', day1),
            entry('a2', day1 + 3600_000),
            entry('a3', day1 + 86_400_000),
        ]);
        expect(days.length).to.equal(2);
        expect(days[0]?.entries.map((e) => e.articleId)).to.deep.equal(['a1', 'a2']);
        expect(days[1]?.entries.map((e) => e.articleId)).to.deep.equal(['a3']);
    });

    it('returns empty for no entries', () => {
        expect(groupEntriesByDay([])).to.deep.equal([]);
    });
});

describe('parsePrimer', () => {
    it('parses essential rows and drops malformed ones', () => {
        const parsed = parsePrimer({
            clusterId: 'topic:1',
            label: 'battery grid',
            memberCount: 42,
            sourceCount: 3,
            generatedAt: 5000,
            cached: true,
            essential: [
                { articleId: 'a1', title: 'First', publishedAt: 1000, role: 'Origin', excerpt: 'E1' },
                { bad: true },
            ],
        });
        expect(parsed?.cached).to.equal(true);
        expect(parsed?.essential.length).to.equal(1);
        expect(parsed?.essential[0]?.role).to.equal('Origin');
    });

    it('returns null without cluster identity', () => {
        expect(parsePrimer({ essential: [] })).to.equal(null);
    });
});

describe('buildPrimerCard', () => {
    it('renders roles, excerpts, and opens rows', () => {
        const opened: string[] = [];
        const card = buildPrimerCard(
            {
                clusterId: 'topic:1',
                label: 'battery grid',
                memberCount: 42,
                sourceCount: 2,
                generatedAt: Date.parse('2026-12-05T12:00:00Z'),
                cached: false,
                essential: [
                    { articleId: 'a1', title: 'First', publishedAt: 1000, role: 'Origin', excerpt: 'How it started.' },
                ],
            },
            (id) => opened.push(id),
        );
        expect(card.querySelector('.primer-role')?.textContent).to.equal('Origin');
        expect(card.querySelector('.primer-excerpt')?.textContent).to.equal('How it started.');
        (card.querySelector('.primer-title') as HTMLButtonElement).click();
        expect(opened).to.deep.equal(['a1']);
    });

    it('shows the empty state with no essential rows', () => {
        const card = buildPrimerCard(
            {
                clusterId: 't',
                label: 'l',
                memberCount: 0,
                sourceCount: 0,
                generatedAt: 0,
                cached: false,
                essential: [],
            },
            () => {},
        );
        expect(card.querySelector('.primer-empty')).to.not.equal(null);
    });
});
