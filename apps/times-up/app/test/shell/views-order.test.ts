import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { DEFAULT_VIEWS_ORDER, moveViewKey } from '../../src/services/views-order';

describe('moveViewKey', () => {
    it('crosses the Interesting block into the top group', () => {
        const next = moveViewKey(DEFAULT_VIEWS_ORDER, 'frontpage', 'all', 'before');
        const expectedLead = ['frontpage', 'all', 'today'];
        expect(next.slice(0, expectedLead.length)).to.deep.equal(expectedLead);
    });

    it('lands second when dropped between the pinned rows', () => {
        const next = moveViewKey(DEFAULT_VIEWS_ORDER, 'frontpage', 'all', 'after');
        const expectedLead = ['all', 'frontpage', 'today'];
        expect(next.slice(0, expectedLead.length)).to.deep.equal(expectedLead);
    });

    it('still reorders within a group', () => {
        const next = moveViewKey(DEFAULT_VIEWS_ORDER, 'brief', 'alerts', 'before');
        expect(next.indexOf('brief')).to.equal(next.indexOf('alerts') - 1);
    });

    it('appends with no target and ignores an unknown drag', () => {
        expect(moveViewKey(DEFAULT_VIEWS_ORDER, 'ask', null).at(-1)).to.equal('ask');
        expect(moveViewKey(DEFAULT_VIEWS_ORDER, 'nope', 'all')).to.deep.equal(DEFAULT_VIEWS_ORDER);
    });
});
