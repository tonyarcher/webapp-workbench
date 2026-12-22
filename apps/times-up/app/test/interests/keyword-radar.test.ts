// Keyword radar candidates: what the reader sees ranked, with saved volume and spin.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { rankKeywordCandidates } from '../../src/services/discover/keywords';
import type { KeywordPreference } from '../../src/services/storage/keyword-preferences';

const AI = 'ai';
const CRYPTO = 'crypto';
const CLIMBING = 'climbing';
const NEWS = 'news';
const SHORT_WORD = 'app';
const COUNT_TWO = 2;
const CAP = 2;

function pref(
    key: string,
    volume: KeywordPreference['volume'],
    spin: KeywordPreference['spin'] = 'any',
): KeywordPreference {
    return { key, volume, spin, updatedAt: 1 };
}

describe('keyword radar candidates', () => {
    it('counts wire interests and long words from source labels', () => {
        const rows = rankKeywordCandidates([AI, AI], ['Climbing Daily'], []);
        expect(rows.find((row) => row.key === AI)?.count).to.equal(COUNT_TWO);
        expect(rows.some((row) => row.key === CLIMBING)).to.equal(true);
    });

    it('drops short source words but keeps short wire interests', () => {
        const rows = rankKeywordCandidates([AI], [SHORT_WORD + ' ' + NEWS], []);
        expect(rows.some((row) => row.key === SHORT_WORD)).to.equal(false);
        expect(rows.some((row) => row.key === NEWS)).to.equal(true);
        expect(rows.some((row) => row.key === AI)).to.equal(true);
    });

    it('ranks more above less above mute, even against a higher count', () => {
        const rows = rankKeywordCandidates([CRYPTO, CRYPTO, CRYPTO, AI], [], [pref(CRYPTO, 'less'), pref(AI, 'more')]);
        expect(rows.map((row) => row.key)).to.deep.equal([AI, CRYPTO]);
    });

    it('orders mute last', () => {
        const rows = rankKeywordCandidates([CRYPTO, CRYPTO, AI], [], [pref(CRYPTO, 'mute')]);
        expect(rows[0]?.key).to.equal(AI);
        expect(rows[rows.length - 1]?.key).to.equal(CRYPTO);
    });

    it('orders by count at the same volume', () => {
        const rows = rankKeywordCandidates([AI, CRYPTO, CRYPTO], [], []);
        expect(rows.map((row) => row.key)).to.deep.equal([CRYPTO, AI]);
    });

    it('breaks ties alphabetically', () => {
        const rows = rankKeywordCandidates([CRYPTO, AI], [], []);
        expect(rows.map((row) => row.key)).to.deep.equal([AI, CRYPTO]);
    });

    it('carries saved volume and spin, defaulting to more and any', () => {
        const rows = rankKeywordCandidates([AI, CRYPTO], [], [pref(AI, 'less', 'negative')]);
        expect(rows.find((row) => row.key === AI)).to.deep.equal({
            key: AI,
            count: 1,
            volume: 'less',
            spin: 'negative',
        });
        expect(rows.find((row) => row.key === CRYPTO)?.volume).to.equal('more');
        expect(rows.find((row) => row.key === CRYPTO)?.spin).to.equal('any');
    });

    it('caps the list', () => {
        const rows = rankKeywordCandidates([AI, CRYPTO, CLIMBING], [], [], CAP);
        expect(rows.length).to.equal(CAP);
    });

    it('returns nothing when there are no candidates', () => {
        expect(rankKeywordCandidates([], [], [])).to.deep.equal([]);
    });
});
