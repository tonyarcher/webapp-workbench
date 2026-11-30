import { expect } from '@esm-bundle/chai';
import type { ScrollItem } from '../src/types';
import '../src/index';

const youtubeItem: ScrollItem = {
    id: 1,
    title: 'YT',
    videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
};

// Renders are batched in a microtask; two frames also cover nested renders
// triggered by the media element syncing its own state.
async function settle(): Promise<void> {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

describe('vsc-media-video in-place sync', () => {
    it('keeps the embed iframe across progress, duration, play, and sound updates', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = youtubeItem;
        element.active = true;
        document.body.appendChild(element);
        await settle();

        const iframe = element.shadowRoot.querySelector('iframe') as HTMLIFrameElement;
        expect(iframe, 'embed renders an iframe').to.exist;
        iframe.setAttribute('data-keep', 'yes');

        element.embedDuration = 30;
        element.embedTime = 7;
        element.playing = true;
        element.soundOn = true;
        await settle();

        expect(element.shadowRoot.querySelector('iframe')).to.equal(iframe);
        expect(iframe.getAttribute('data-keep')).to.equal('yes');
        expect(element.shadowRoot.querySelector('.seek-bar'), 'seek bar appears on duration').to.exist;

        element.embedTime = 12;
        await settle();
        expect(element.shadowRoot.querySelector('iframe')).to.equal(iframe);

        element.remove();
    });

    it('keeps the native video node when active toggles', async function () {
        this.timeout(10_000);
        const element = document.createElement('vsc-media-video') as any;
        element.item = { id: 2, title: 'Native', videoUrl: 'https://example.com/v.mp4' };
        element.active = true;
        document.body.appendChild(element);
        let deadline = Date.now() + 4_000;
        while (Date.now() < deadline && !element.shadowRoot.querySelector('video')) await settle();
        if (!element.shadowRoot.querySelector('video') && element.shadowRoot.querySelector('.fallback-button')) {
            (element.shadowRoot.querySelector('.fallback-button') as HTMLButtonElement).click();
            deadline = Date.now() + 4_000;
            while (Date.now() < deadline && !element.shadowRoot.querySelector('video')) await settle();
        }

        const video = element.shadowRoot.querySelector('video') as HTMLVideoElement;
        expect(video, 'native video renders').to.exist;
        video.setAttribute('data-keep', 'yes');

        element.active = false;
        await settle();
        expect(element.shadowRoot.querySelector('video')).to.equal(video);

        element.active = true;
        await settle();
        expect(element.shadowRoot.querySelector('video')).to.equal(video);

        element.remove();
    });
});

describe('vsc-scroll-slide in-place updates', () => {
    it('keeps the media element when active changes or info expands', async () => {
        const element = document.createElement('vsc-scroll-slide') as any;
        element.item = youtubeItem;
        element.active = true;
        document.body.appendChild(element);
        await settle();

        const media = element.shadowRoot.querySelector('vsc-media-video');
        expect(media, 'slide renders its video').to.exist;
        media!.setAttribute('data-keep', 'yes');

        element.active = false;
        await settle();
        expect(element.shadowRoot.querySelector('vsc-media-video')).to.equal(media);

        element.active = true;
        await settle();
        expect(element.shadowRoot.querySelector('vsc-media-video')).to.equal(media);

        element.item = { id: 3, title: 'Hello', body: 'World' };
        await settle();
        const textMedia = element.shadowRoot.querySelector('vsc-media-text');
        expect(textMedia, 'slide renders text media').to.exist;
        textMedia!.setAttribute('data-keep', 'yes');

        const button = element.shadowRoot.querySelector('.expand-button') as HTMLButtonElement;
        expect(element.shadowRoot.querySelector('.slide-title'), 'text starts expanded').to.exist;
        button.click();
        await settle();
        expect(element.shadowRoot.querySelector('vsc-media-text')).to.equal(textMedia);
        expect(element.shadowRoot.querySelector('.slide-title'), 'collapse removes the title in place').to.not.exist;
        button.click();
        await settle();
        expect(element.shadowRoot.querySelector('vsc-media-text')).to.equal(textMedia);
        expect(element.shadowRoot.querySelector('.slide-title'), 'expand restores the title in place').to.exist;

        element.remove();
    });
});

describe('vsc-scroll-viewport', () => {
    async function mount(items: ScrollItem[]): Promise<{ host: HTMLElement; viewport: any; scroller: HTMLElement }> {
        const host = document.createElement('div');
        host.style.height = '400px';
        document.body.appendChild(host);
        const viewport = document.createElement('vsc-scroll-viewport') as any;
        viewport.items = items;
        viewport.startIndex = 1;
        host.appendChild(viewport);
        await settle();
        const scroller = viewport.shadowRoot.querySelector('.scroll-viewport') as HTMLElement;
        return { host, viewport, scroller };
    }

    it('does not rebuild or jump when items are replaced in place', async () => {
        const items = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, title: `Item ${i}` }));
        const { host, viewport, scroller } = await mount(items);
        expect(scroller.clientHeight, 'viewport has layout').to.be.greaterThan(0);
        expect(scroller.scrollTop, 'startIndex is applied').to.equal(400);
        scroller.setAttribute('data-keep', 'yes');

        viewport.items = items.map((item) => ({ ...item }));
        await settle();

        expect(viewport.shadowRoot.querySelector('.scroll-viewport')).to.equal(scroller);
        expect(scroller.getAttribute('data-keep')).to.equal('yes');
        expect(scroller.scrollTop, 'current slide is preserved').to.equal(400);
        host.remove();
    });

    it('does not rebuild on pointerdown and keeps the active slide mounted', async () => {
        const items = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, title: `Item ${i}` }));
        const { host, viewport, scroller } = await mount(items);
        const activeSlide = viewport.shadowRoot.querySelector('.slide-inner.active vsc-scroll-slide');
        expect(activeSlide, 'start slide is active').to.exist;

        scroller.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
        await settle();
        expect(viewport.shadowRoot.querySelector('.scroll-viewport')).to.equal(scroller);
        window.dispatchEvent(new PointerEvent('pointerup'));

        scroller.scrollTop = 800;
        scroller.dispatchEvent(new Event('scroll'));
        await settle();
        expect(viewport.shadowRoot.querySelector('.scroll-viewport')).to.equal(scroller);
        const slidesAfter = viewport.shadowRoot.querySelectorAll('vsc-scroll-slide');
        expect(slidesAfter[1], 'previous slide stays mounted inside the shifted window').to.equal(activeSlide);
        expect(slidesAfter[2], 'new slide becomes active').to.equal(
            viewport.shadowRoot.querySelector('.slide-inner.active vsc-scroll-slide'),
        );
        host.remove();
    });

    it('mounts only the active window of slides', async () => {
        const items = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, title: `Item ${i}` }));
        const { host, viewport } = await mount(items);
        // startIndex 1 -> SLIDE_WINDOW 2 -> indexes 0..3 are mounted.
        expect(viewport.shadowRoot.querySelectorAll('vsc-scroll-slide').length).to.equal(4);
        host.remove();
    });
});
