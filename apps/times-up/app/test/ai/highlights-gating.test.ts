import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { chooseHighlightProvider } from '../../src/services/content/highlights';

describe('highlight provider gating', () => {
    it('uses Chrome first, then an enabled server, otherwise nothing', () => {
        expect(chooseHighlightProvider(true, true)).to.equal('chrome');
        expect(chooseHighlightProvider(false, true)).to.equal('server');
        expect(chooseHighlightProvider(false, false)).to.equal('none');
    });
});
