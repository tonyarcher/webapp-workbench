import { expect } from '@esm-bundle/chai';
import '../../src/index';
import { item, settle } from '../core/helpers';

const ITEM_ID_3 = 3;
const ITEM_ID_4 = 4;
const ITEM_ID_5 = 5;
const ITEM_ID_6 = 6;

const TIKTOK = 'https://www.tiktok.com/@user/video/1234567890';
const INSTAGRAM = 'https://www.instagram.com/reel/CxYz123AbCd/';

describe('letterbox metadata cases', () => {
    it('renders the byline, caption, date, source id, and source link', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(1, {
            title: 'A TikTok caption',
            videoUrl: TIKTOK,
            author: 'user',
            authorName: 'Display Name',
            date: '2026-11-29 10:00:00',
            originalUrl: 'https://example.com/original',
        });
        element.active = true;
        document.body.appendChild(element);
        await settle();

        const meta = element.shadowRoot.querySelector('.slide-meta');
        expect(meta).to.exist;
        expect(meta.querySelector('.meta-date')?.textContent).to.equal('2026-11-29');
        expect(meta.querySelector('.meta-name')?.textContent).to.equal('Display Name');
        expect(meta.querySelector('.meta-author')?.textContent).to.equal('@user');
        expect(meta.querySelector('.meta-caption')?.textContent).to.equal('A TikTok caption');
        expect(meta.querySelector('.meta-source')?.textContent).to.equal('TikTok 1234567890');
        element.remove();
    });

    it('uses the handle as the caption when the title repeats it', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(2, { title: '@user', author: 'user', videoUrl: TIKTOK });
        element.active = true;
        document.body.appendChild(element);
        await settle();
        expect(element.shadowRoot.querySelector('.meta-author')?.textContent).to.equal('@user');
        expect(element.shadowRoot.querySelector('.meta-caption')).to.equal(null);
        element.remove();
    });

    it('does not repeat a display name that equals the handle', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(ITEM_ID_3, { title: 'Clip', author: 'user', authorName: 'user', videoUrl: TIKTOK });
        element.active = true;
        document.body.appendChild(element);
        await settle();
        expect(element.shadowRoot.querySelector('.meta-name')).to.equal(null);
        element.remove();
    });

    it('builds Instagram and Redgifs source ids and profile links', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(ITEM_ID_4, { title: 'Reel', author: 'iguser', videoUrl: INSTAGRAM });
        element.active = true;
        document.body.appendChild(element);
        await settle();
        expect(element.shadowRoot.querySelector('.meta-source')?.textContent).to.equal('Instagram CxYz123AbCd');
        expect(element.shadowRoot.querySelector('a.meta-author')?.getAttribute('href')).to.contain(
            'instagram.com/iguser',
        );

        element.item = item(ITEM_ID_5, { title: 'Redgif', videoUrl: 'https://www.redgifs.com/watch/abc' });
        await settle();
        expect(element.shadowRoot.querySelector('.meta-source')).to.equal(null);
        element.remove();
    });

    it('omits stats and source links when the post has none', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = item(ITEM_ID_6, { title: 'Plain link', url: 'https://example.com', mediaType: 'Link' });
        element.active = true;
        document.body.appendChild(element);
        await settle();
        expect(element.shadowRoot.querySelector('.stats-row')).to.equal(null);
        expect(element.shadowRoot.querySelector('.open-link')).to.equal(null);
        element.remove();
    });
});
