import { expect } from '@esm-bundle/chai';
import '../../src/index';
import { item, settle } from '../core/helpers';

const EXPECTED_CAROUSEL_SLIDES = 3;
const EXPECTED_DOT_COUNT = 3;

describe('vsc-media-image', () => {
    it('renders only safe image URLs with alt text and no-referrer', async () => {
        const el = document.createElement('vsc-media-image') as any;
        el.images = ['https://example.com/a.png', 'javascript:alert(1)', 'https://example.com/b.png'];
        document.body.appendChild(el);
        await settle();

        expect(el.shadowRoot.querySelectorAll('.carousel-slide').length).to.equal(EXPECTED_CAROUSEL_SLIDES);
        expect(el.shadowRoot.querySelectorAll('.media-img').length).to.equal(2);
        const img = el.shadowRoot.querySelector('.media-img') as HTMLImageElement;
        expect(img.getAttribute('alt')).to.equal('');
        expect(img.getAttribute('referrerpolicy')).to.equal('no-referrer');
        el.remove();
    });

    it('advances and retreats with arrows and dots', async () => {
        const el = document.createElement('vsc-media-image') as any;
        el.images = ['https://example.com/a.png', 'https://example.com/b.png', 'https://example.com/c.png'];
        document.body.appendChild(el);
        await settle();

        const track = el.shadowRoot.querySelector('.carousel-track') as HTMLElement;
        const dots = el.shadowRoot.querySelectorAll('.carousel-dots .dot');
        expect(dots.length).to.equal(EXPECTED_DOT_COUNT);

        (el.shadowRoot.querySelector('.carousel-arrow.next') as HTMLButtonElement).click();
        await settle();
        expect(track.style.transform).to.equal('translateX(-100%)');
        expect(dots[1]?.classList.contains('active')).to.equal(true);

        (el.shadowRoot.querySelector('.carousel-arrow.prev') as HTMLButtonElement).click();
        await settle();
        expect(track.style.transform).to.equal('translateX(0%)');
        expect(dots[0]?.classList.contains('active')).to.equal(true);
        el.remove();
    });

    it('swipes on drag and suppresses the click that follows a drag', async () => {
        const el = document.createElement('vsc-media-image') as any;
        el.images = ['https://example.com/a.png', 'https://example.com/b.png'];
        document.body.appendChild(el);
        await settle();

        const stage = el.shadowRoot.querySelector('.media-stage') as HTMLElement;
        const track = el.shadowRoot.querySelector('.carousel-track') as HTMLElement;

        stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', clientX: 100 }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 80 }));
        window.dispatchEvent(new PointerEvent('pointerup'));
        await settle();
        expect(track.style.transform, 'small drag does not change slide').to.equal('translateX(0%)');

        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        stage.dispatchEvent(click);
        expect(click.defaultPrevented, 'drag click is swallowed').to.equal(true);

        stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', clientX: 100 }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40 }));
        window.dispatchEvent(new PointerEvent('pointerup'));
        await settle();
        expect(track.style.transform, 'long drag advances').to.equal('translateX(-100%)');
        el.remove();
    });
});

describe('vsc-media-text', () => {
    it('renders the title and body, and a marker for an empty body', async () => {
        const el = document.createElement('vsc-media-text') as any;
        el.item = item(1, { title: 'Hello', body: 'World' });
        document.body.appendChild(el);
        await settle();

        expect(el.shadowRoot.querySelector('.text-title')?.textContent).to.equal('Hello');
        expect(el.shadowRoot.querySelector('.text-body')?.textContent).to.equal('World');

        el.item = item(2, { title: 'Empty' });
        await settle();
        expect(el.shadowRoot.querySelector('.text-body.empty')?.textContent).to.equal('No body text.');
        el.remove();
    });
});
