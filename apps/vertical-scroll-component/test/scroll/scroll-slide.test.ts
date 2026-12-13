import { expect } from '@esm-bundle/chai';
import '../../src/index';
import { item, settle } from '../core/helpers';

const ITEM_ID_3 = 3;

describe('vsc-scroll-slide rendering integration', () => {
    it('renders letterbox metadata with date, name, handle, source, and links', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(1, {
            title: 'A TikTok caption',
            videoUrl: 'https://www.tiktok.com/@user/video/1234567890',
            author: 'user',
            authorName: 'Display Name',
            date: '2026-11-29 10:00:00',
            originalUrl: 'https://example.com/original',
        });
        element.active = true;
        document.body.appendChild(element);
        await settle();

        const meta = element.shadowRoot.querySelector('.slide-meta');
        expect(meta, 'letterbox meta renders').to.exist;
        expect(meta?.querySelector('.meta-date')?.textContent).to.equal('2026-11-29');
        expect(meta?.querySelector('.meta-name')?.textContent).to.equal('Display Name');
        expect(meta?.querySelector('.meta-author')?.textContent).to.equal('@user');
        expect(meta?.querySelector('.meta-caption')?.textContent).to.equal('A TikTok caption');
        expect(meta?.querySelector('.meta-source')?.textContent).to.equal('TikTok 1234567890');
        const open = meta?.querySelector('.meta-open') as HTMLAnchorElement;
        expect(open?.getAttribute('href')).to.equal('https://example.com/original');
        expect(open?.getAttribute('rel')).to.equal('noopener noreferrer');
        element.remove();
    });

    it('renders link chip, stats, and source links for standard items', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(2, {
            title: 'An article',
            mediaType: 'Link',
            url: 'https://example.com',
            linkUrl: 'https://example.com/article',
            originalUrl: 'https://example.com/article',
            metaLine: 'r/example',
            stats: { up: 1200, down: 4, comments: 7 },
        });
        document.body.appendChild(element);
        await settle();

        const chip = element.shadowRoot.querySelector('.link-chip') as HTMLAnchorElement;
        expect(chip?.getAttribute('href')).to.equal('https://example.com/article');
        expect(chip?.getAttribute('rel')).to.equal('noopener noreferrer');
        expect(element.shadowRoot.querySelector('.meta-text')?.textContent).to.equal('r/example');
        expect(element.shadowRoot.querySelector('.stats-row')?.textContent).to.contain('1.2K');
        expect(element.shadowRoot.querySelector('.open-link')?.getAttribute('href')).to.equal(
            'https://example.com/article',
        );
        element.remove();
    });

    it('delegates togglePlay to the active media element', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(ITEM_ID_3, { title: 'YT', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
        element.active = true;
        document.body.appendChild(element);
        await settle();

        const video = element.shadowRoot.querySelector('vsc-media-video') as any;
        let calls = 0;
        video.togglePlay = (): void => {
            calls++;
        };
        element.togglePlay();
        expect(calls).to.equal(1);
        element.remove();
    });

    it('gates media behind a content warning until revealed', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(1, {
            title: 'CW image',
            mediaType: 'Image',
            imageUrls: ['https://example.com/cat.png'],
            warning: 'Spoiler ahead',
        });
        element.active = true;
        document.body.appendChild(element);
        await settle();

        const container = element.shadowRoot.querySelector('.scroll-slide') as HTMLElement;
        expect(container.classList.contains('cw-gated')).to.equal(true);
        const toggle = element.shadowRoot.querySelector('.cw-toggle') as HTMLButtonElement;
        expect(toggle?.textContent).to.equal('Show media');
        expect(toggle?.getAttribute('aria-expanded')).to.equal('false');
        toggle.click();
        await settle();
        expect(container.classList.contains('cw-gated')).to.equal(false);
        expect(toggle.getAttribute('aria-expanded')).to.equal('true');
        element.remove();
    });
});
