import { expect } from '@esm-bundle/chai';

const SIXTY_FIVE_S = 65;
import '../../src/index';

describe('vsc-media-video time formatting', () => {
    it('formats seconds as m:ss with a zero-padded remainder', () => {
        const element = document.createElement('vsc-media-video') as any;
        document.body.appendChild(element);
        expect(element.formatTime(SIXTY_FIVE_S)).to.equal('1:05');
        element.remove();
    });
});
