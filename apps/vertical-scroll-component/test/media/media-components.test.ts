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

describe('vsc-media-image sensitive', () => {
    it('blurs sensitive media until activated', async () => {
        const el = document.createElement('vsc-media-image') as any;
        el.images = ['https://example.com/secret.png'];
        el.sensitive = true;
        document.body.appendChild(el);
        await settle();

        const stage = el.shadowRoot.querySelector('.media-stage') as HTMLElement;
        expect(stage.classList.contains('sensitive-blur')).to.equal(true);
        expect(stage.getAttribute('role')).to.equal('button');
        stage.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle();
        expect(stage.classList.contains('sensitive-blur')).to.equal(false);
        expect(stage.getAttribute('aria-label')).to.equal(null);
        el.sensitive = false;
        await settle();
        el.sensitive = true;
        await settle();
        const restaged = el.shadowRoot.querySelector('.media-stage') as HTMLElement;
        expect(restaged.classList.contains('sensitive-blur')).to.equal(true);
        restaged.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await settle();
        expect(restaged.classList.contains('sensitive-blur')).to.equal(false);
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

    it('collapses the body behind a content warning until expanded', async () => {
        const el = document.createElement('vsc-media-text') as any;
        el.item = item(1, { title: 'Spoiler', body: 'Hidden body', warning: 'Spoiler ahead' });
        document.body.appendChild(el);
        await settle();

        expect(el.shadowRoot.querySelector('.warning-label')?.textContent).to.equal('Spoiler ahead');
        expect(el.shadowRoot.querySelector('.text-body')).to.equal(null);
        const toggle = el.shadowRoot.querySelector('.warning-toggle') as HTMLButtonElement;
        expect(toggle.getAttribute('aria-expanded')).to.equal('false');
        toggle.click();
        await settle();
        expect(el.shadowRoot.querySelector('.text-body')?.textContent).to.equal('Hidden body');
        const toggled = el.shadowRoot.querySelector('.warning-toggle') as HTMLButtonElement;
        expect(toggled.getAttribute('aria-expanded')).to.equal('true');
        el.remove();
    });

    it('substitutes custom emoji as images with shortcode alt text', async () => {
        const el = document.createElement('vsc-media-text') as any;
        el.item = item(1, {
            title: 'Emoji',
            body: 'hi :wave: and :missing: and :evil:',
            emojis: [
                { shortcode: 'wave', url: 'https://example.com/wave.png' },
                { shortcode: 'evil', url: 'javascript:alert(1)' },
            ],
        });
        document.body.appendChild(el);
        await settle();

        const img = el.shadowRoot.querySelector('.emoji-img') as HTMLImageElement;
        expect(img?.getAttribute('alt')).to.equal(':wave:');
        expect(img?.getAttribute('src')).to.equal('https://example.com/wave.png');
        expect(el.shadowRoot.querySelector('.text-body')?.textContent).to.contain(':missing:');
        expect(el.shadowRoot.querySelector('.text-body')?.textContent).to.contain(':evil:');
        el.remove();
    });

    it('renders a read-only poll with percents and the voted option marked', async () => {
        const el = document.createElement('vsc-media-text') as any;
        el.item = item(1, {
            title: 'Poll',
            body: 'Pick one',
            poll: {
                options: [
                    { title: 'Cats', votes: 3 },
                    { title: 'Dogs', votes: 1 },
                ],
                multiple: false,
                votedIndices: [0],
                expiresAt: null,
            },
        });
        document.body.appendChild(el);
        await settle();

        const labels = Array.from<Element>(el.shadowRoot.querySelectorAll('.poll-label')).map(
            (node) => node.textContent,
        );
        expect(labels).to.deep.equal(['✓ Cats', 'Dogs']);
        const values = Array.from<Element>(el.shadowRoot.querySelectorAll('.poll-value')).map(
            (node) => node.textContent,
        );
        expect(values).to.deep.equal(['75%', '25%']);
        expect(el.shadowRoot.querySelector('.poll-total')?.textContent).to.equal('4 votes');
        el.remove();
    });

    it('renders mention and hashtag chips as named links', async () => {
        const el = document.createElement('vsc-media-text') as any;
        el.item = item(1, {
            title: 'Chips',
            body: 'Body',
            chips: [
                { label: '@alice@mast.example', url: 'https://mast.example/@alice' },
                { label: '#fediverse', url: null },
            ],
        });
        document.body.appendChild(el);
        await settle();

        const anchor = el.shadowRoot.querySelector('a.text-chip') as HTMLAnchorElement;
        expect(anchor?.textContent).to.equal('@alice@mast.example');
        expect(anchor?.getAttribute('href')).to.equal('https://mast.example/@alice');
        expect(anchor?.getAttribute('rel')).to.equal('noopener noreferrer');
        expect(el.shadowRoot.querySelector('span.text-chip')?.textContent).to.equal('#fediverse');
        el.remove();
    });
});
