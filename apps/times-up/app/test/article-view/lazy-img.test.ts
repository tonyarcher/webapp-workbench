import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/lazy-img/lazy-img';

const MAX_POLLS = 20;

describe('lazy-img', () => {
    let host: HTMLElement | undefined;

    afterEach(() => {
        host?.remove();
        host = undefined;
    });

    it('loads an image when src is assigned as a property', async () => {
        host = document.createElement('div');
        document.body.append(host);
        const el = document.createElement('lazy-img') as HTMLElement & { src: string };
        host.appendChild(el);
        el.src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"%3E%3C/svg%3E';
        let img: HTMLImageElement | null = null;
        for (let i = 0; i < MAX_POLLS; i++) {
            img = (el.shadowRoot ?? el).querySelector('img');
            if (img) break;
            await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        expect(img?.getAttribute('src')).to.equal(
            'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"%3E%3C/svg%3E',
        );
    });
});
