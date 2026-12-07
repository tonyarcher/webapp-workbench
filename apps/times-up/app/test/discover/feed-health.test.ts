import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    REMOVAL_UNDO_MS,
    deriveHealth,
    pruneSelection,
    removalMessage,
    toggleSelection,
    viewHealth,
} from '../../src/services/feeds/feed-health';
import type { Feed } from '../../src/packages/core/types';

const EXPECTED_REMOVAL_UNDO_MS = 8_000;
const EXPECTED_DUPE_COUNT = 3;
const EXPECTED_AGE_DAYS = 9;
const STALE_FEED_AGE_DAYS = 9;
const FEED_AGE_DAYS = 30;
const MILLISECONDS_PER_SECOND = 1000;

const DAY = 24 * 60 * 60 * MILLISECONDS_PER_SECOND;
const now = 1_800_000_000_000;

function feed(over: Partial<Feed> = {}): Feed {
    return {
        id: 'f1',
        title: 'Example',
        url: 'https://example.com/feed',
        folderIds: [],
        unread: 0,
        addedAt: now - FEED_AGE_DAYS * DAY,
        ...over,
    };
}

describe('feed health derivation', () => {
    it('ranks unreachable before stale before healthy', () => {
        const rows = deriveHealth(
            [
                feed({ id: 'ok', title: 'OK' }),
                feed({ id: 'stale', title: 'Stale', lastError: 'HTTP 500' }),
                feed({ id: 'bad', title: 'Bad', consecutiveFailures: 3 }),
            ],
            {},
            now,
        );

        expect(rows.map((r) => r.feed.id)).to.deep.equal(['bad', 'stale', 'ok']);
    });

    it('uses lastFetchedAt for age and suggests refresh on a failed fetch', () => {
        const rows = deriveHealth(
            [feed({ lastFetchedAt: now - STALE_FEED_AGE_DAYS * DAY, lastError: 'timeout' })],
            {},
            now,
        );

        expect(rows[0]?.kind).to.equal('stale');
        expect(rows[0]?.ageDays).to.equal(EXPECTED_AGE_DAYS);
        expect(rows[0]?.suggestion).to.contain('Refresh');
    });

    it('marks a never-fetched feed with null age', () => {
        const rows = deriveHealth([feed()], {}, now);

        expect(rows[0]?.kind).to.equal('ok');
        expect(rows[0]?.ageDays).to.equal(null);
    });

    it('filters low-volume feeds and sorts by recent count', () => {
        const rows = deriveHealth(
            [
                feed({ id: 'a', title: 'Alpha', lastFetchedAt: now }),
                feed({ id: 'b', title: 'Beta', lastFetchedAt: now }),
            ],
            { a: 2, b: 40 },
            now,
        );

        const low = viewHealth(rows, { kind: 'all', maxRecent: 5, sort: 'recent' });

        expect(low.map((r) => r.feed.id)).to.deep.equal(['a']);
    });
    it('shift-click selects the visible range from the anchor', () => {
        const rows = deriveHealth(
            [feed({ id: 'a', title: 'Alpha' }), feed({ id: 'b', title: 'Beta' }), feed({ id: 'c', title: 'Gamma' })],
            {},
            now,
        );
        const ordered = viewHealth(rows, { kind: 'all', maxRecent: null, sort: 'name' });

        const first = toggleSelection(new Set(), ordered, -1, 0, false);
        const ranged = toggleSelection(first.selected, ordered, first.anchor, 2, true);

        expect([...ranged.selected]).to.deep.equal(['a', 'b', 'c']);
    });

    it('prunes stale selection ids', () => {
        const kept = feed({ id: 'keep' });
        const pruned = pruneSelection(['keep', 'gone'], [kept]);

        expect([...pruned]).to.deep.equal(['keep']);
    });

    it('reports duplicate counts from recent window', () => {
        const rows = deriveHealth([feed({ id: 'a' })], { a: 10 }, now, { a: 3 });
        expect(rows[0]?.dupes).to.equal(EXPECTED_DUPE_COUNT);
    });

    it('suggests replacing a permanently moved feed', () => {
        const rows = deriveHealth([feed({ movedToUrl: 'https://example.com/new.xml' })], {}, now);
        expect(rows[0]?.suggestion).to.contain('moved to https://example.com/new.xml');
    });

    it('names the feeds in a bulk removal confirm with undo window', () => {
        const message = removalMessage(['Alpha', 'Beta', 'Gamma', 'Delta']);

        expect(message).to.contain('Remove 4 feeds');
        expect(message).to.contain('Alpha, Beta, Gamma and 1 more');
        expect(message).to.contain('undo window');
        expect(REMOVAL_UNDO_MS).to.equal(EXPECTED_REMOVAL_UNDO_MS);
    });

    it('never proposes removal', () => {
        const rows = deriveHealth([feed({ consecutiveFailures: 9 })], {}, now);

        expect(rows[0]?.suggestion).to.not.contain('Unfollow permanently');
        expect(rows[0]?.suggestion.toLowerCase()).to.not.contain('delete');
    });
});
