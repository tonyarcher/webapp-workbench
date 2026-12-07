import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { composeFacetQuery, toggleFacetChoice } from '../../src/services/discover/facet-query';
import { parseFacetResponse } from '../../src/services/api/discover/api-facets';

const EXPECTED_TOTAL_SCANNED = 42;

const NOW = Date.parse('2026-12-05T12:00:00Z');

describe('composeFacetQuery', () => {
    it('returns trimmed text alone with no selection', () => {
        expect(composeFacetQuery('  batteries  ', {}, NOW)).to.equal('batteries');
    });

    it('composes name operators quoted', () => {
        const q = composeFacetQuery(
            'batteries',
            {
                feed: { value: 'f1', label: 'Daily News' },
                author: { value: 'Ada Lovelace', label: 'Ada Lovelace' },
            },
            NOW,
        );
        expect(q).to.equal('batteries feed:"Daily News" author:"Ada Lovelace"');
    });

    it('composes topic, state, media, signal, and length operators', () => {
        const q = composeFacetQuery(
            '',
            {
                topic: { value: 'phrase:airbus a350', label: 'airbus a350' },
                state: { value: 'starred', label: 'Starred' },
                media: { value: 'image', label: 'With image' },
                signal: { value: 'popular', label: 'Popular (4+)' },
                length: { value: 'long', label: 'Long' },
            },
            NOW,
        );
        expect(q).to.equal('topic:"phrase:airbus a350" is:starred has:image is:popular len:long');
    });

    it('expands date buckets to after/before ranges', () => {
        expect(composeFacetQuery('', { date: { value: 'today', label: 'Today' } }, NOW)).to.equal(
            'after:2026-12-05 before:2026-12-05',
        );
        expect(composeFacetQuery('', { date: { value: 'week', label: 'Last 7 days' } }, NOW)).to.equal(
            'after:2026-11-29 before:2026-12-04',
        );
        expect(composeFacetQuery('', { date: { value: 'month', label: 'Last 30 days' } }, NOW)).to.equal(
            'after:2026-11-06 before:2026-11-28',
        );
        expect(composeFacetQuery('', { date: { value: 'older', label: 'Older' } }, NOW)).to.equal('before:2026-11-05');
    });

    it('strips quotes from labels', () => {
        const q = composeFacetQuery('', { feed: { value: 'f1', label: 'Daily "News"' } }, NOW);
        expect(q).to.equal('feed:"Daily News"');
    });
});

describe('toggleFacetChoice', () => {
    it('sets, replaces, and clears one value per dimension', () => {
        const first = toggleFacetChoice({}, 'feed', { value: 'f1', label: 'One' });
        expect(first.feed?.value).to.equal('f1');
        const replaced = toggleFacetChoice(first, 'feed', { value: 'f2', label: 'Two' });
        expect(replaced.feed?.value).to.equal('f2');
        const cleared = toggleFacetChoice(replaced, 'feed', { value: 'f2', label: 'Two' });
        expect(cleared.feed).to.equal(undefined);
    });
});

describe('parseFacetResponse', () => {
    it('parses dimensions and drops malformed values', () => {
        const parsed = parseFacetResponse({
            totalScanned: 42,
            truncated: true,
            dimensions: [
                { key: 'feed', label: 'Feed', values: [{ value: 'f1', label: 'Daily', count: 3 }, { bad: true }] },
                { nope: true },
            ],
        });
        expect(parsed?.totalScanned).to.equal(EXPECTED_TOTAL_SCANNED);
        expect(parsed?.truncated).to.equal(true);
        expect(parsed?.dimensions.length).to.equal(1);
        expect(parsed?.dimensions[0]?.values.length).to.equal(1);
    });

    it('returns null without dimensions array', () => {
        expect(parseFacetResponse({})).to.equal(null);
    });
});
