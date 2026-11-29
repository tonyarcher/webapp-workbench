import { expect } from '@esm-bundle/chai';
import '../src/index';

describe('vsc-media-video time formatting', () => {
    it('formats seconds as m:ss with a zero-padded remainder', () => {
        const element = document.createElement('vsc-media-video') as any;
        document.body.appendChild(element);
        expect(element.formatTime(65)).to.equal('1:05');
        element.remove();
    });
});
