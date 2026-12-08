import { expect } from '@esm-bundle/chai';
import '../../src/index';
import { feed, settle, shadow, shadowAll, waitForEvent, waitMs } from './helpers';

const FEED_ITEM_COUNT = 8;
const WINDOW_CASE_3 = 3;
const WINDOW_CASE_4 = 4;
const EXPECTED_WINDOW_SIZE = 3;
const EXPECTED_END_INDEX = 6;
const EXPECTED_END_WINDOW_SIZE = 4;
const SETTLE_MS = 600;
const LAST_ITEM_INDEX = 7;

const YOUTUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const IMAGES = ['https://example.com/a.png', 'https://example.com/b.png'];

describe('full feed integration', () => {
    it('renders mixed media, pages without remounting, and keeps the window bounded', async () => {
        const items = feed(FEED_ITEM_COUNT, (index) => {
            switch (index) {
                case 0:
                    return { title: 'Video', videoUrl: YOUTUBE };
                case 1:
                    return { title: 'Images', mediaType: 'Image', imageUrls: IMAGES };
                case 2:
                    return { title: 'Text', body: 'Body copy' };
                case WINDOW_CASE_3:
                    return { title: 'Link', mediaType: 'Link', linkUrl: 'https://example.com/article' };
                case WINDOW_CASE_4:
                    return { title: 'TikTok', videoUrl: 'https://www.tiktok.com/@u/video/1234567890' };
                default:
                    return { title: `Post ${index}`, body: `Body ${index}` };
            }
        });

        const wrapper = document.createElement('div');
        wrapper.style.height = '400px';
        document.body.appendChild(wrapper);
        const viewport = document.createElement('vsc-scroll-viewport') as any;
        viewport.items = items;
        wrapper.appendChild(viewport);
        await settle();

        const scroller = shadow(viewport, '.scroll-viewport') as HTMLElement;
        expect(shadowAll(viewport, 'vsc-scroll-slide').length, 'only the window is mounted').to.equal(
            EXPECTED_WINDOW_SIZE,
        );
        const slideZero = shadow(viewport, '.slide-inner.active vsc-scroll-slide') as any;
        expect(slideZero.shadowRoot.querySelector('vsc-media-video'), 'first slide is a video').to.exist;
        const secondSlide = shadowAll(viewport, 'vsc-scroll-slide')[1] as any;
        expect(secondSlide.shadowRoot.querySelector('vsc-media-image'), 'second slide is a carousel').to.exist;

        const videoNode = slideZero.shadowRoot.querySelector('vsc-media-video');

        const changed = waitForEvent(viewport, 'active-index-change');
        viewport.goToIndex(2);
        await changed;
        await settle();

        expect(viewport.activeIndex).to.equal(2);
        expect(shadow(viewport, '.scroll-viewport'), 'scroller is not rebuilt').to.equal(scroller);
        const slideTwo = shadow(viewport, '.slide-inner.active vsc-scroll-slide') as any;
        expect(slideTwo.item.title, 'text slide is active').to.equal('Text');
        expect(slideTwo.shadowRoot.querySelector('vsc-media-text'), 'text media rendered').to.exist;

        // Media survives an expand/collapse of the active text slide.
        const textMedia = slideTwo.shadowRoot.querySelector('vsc-media-text');
        (slideTwo.shadowRoot.querySelector('.expand-button') as HTMLButtonElement).click();
        await settle();
        expect(slideTwo.shadowRoot.querySelector('vsc-media-text')).to.equal(textMedia);

        // The first slide stays mounted inside the shifted window and keeps its media.
        expect(shadowAll(viewport, 'vsc-scroll-slide')[0]).to.equal(slideZero);
        expect(slideZero.shadowRoot.querySelector('vsc-media-video')).to.equal(videoNode);

        viewport.goToIndex(EXPECTED_END_INDEX);
        await settle();
        expect(shadowAll(viewport, 'vsc-scroll-slide').length, 'window stays bounded at the end').to.equal(
            EXPECTED_END_WINDOW_SIZE,
        );
        expect(shadow(viewport, '.slide-inner.active vsc-scroll-slide'), 'an active slide remains mounted').to.exist;

        // Clicking the nav control keeps working after all the in-place updates.
        (shadow(viewport, '.nav-arrow.next') as HTMLButtonElement).click();
        await waitMs(SETTLE_MS);
        await settle();
        expect(viewport.activeIndex).to.equal(LAST_ITEM_INDEX);
        expect(shadow(viewport, '.scroll-viewport')).to.equal(scroller);

        wrapper.remove();
    });
});
