import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { onInterestingStrictness } from '../../src/web-components/article-list/interaction/handlers/article-list-handlers-prefs';

const STARTING_STRICTNESS = 50;
const NEXT_STRICTNESS = 75;

describe('onInterestingStrictness', () => {
    it('reads the value from the composed event detail, not the retargeted element', () => {
        const host = { view: { kind: 'interesting', id: 'all' }, interestingStrictness: STARTING_STRICTNESS };
        onInterestingStrictness(host, new CustomEvent('strictness-change', { detail: NEXT_STRICTNESS }));
        expect(host.interestingStrictness).to.equal(NEXT_STRICTNESS);
    });

    it('ignores events outside the interesting view', () => {
        const host = { view: { kind: 'all', id: 'all' }, interestingStrictness: STARTING_STRICTNESS };
        onInterestingStrictness(host, new CustomEvent('strictness-change', { detail: NEXT_STRICTNESS }));
        expect(host.interestingStrictness).to.equal(STARTING_STRICTNESS);
    });
});
