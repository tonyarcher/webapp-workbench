import { expect } from '@esm-bundle/chai';
import '../../src/index';
import { VideoAutoAdvance } from '../../src/media/media-video-auto-advance';
import { item, settle, waitForEvent } from '../core/helpers';

const SHORT_PHOTO_MS = 20;
const UNAVAILABLE_SHORT_MS = 20;
const UNAVAILABLE_LONG_MS = 150;
const UNAVAILABLE_MEDIUM_MS = 40;
const ITEM_ID_3 = 3;
const ITEM_ID_4 = 4;

const PHOTO_MS = VideoAutoAdvance.PHOTO_MS;
const UNAVAILABLE_MS = VideoAutoAdvance.UNAVAILABLE_MS;

async function mountVideo(overrides: Record<string, unknown>): Promise<any> {
    const element = document.createElement('vsc-media-video') as any;
    Object.assign(element, overrides);
    document.body.appendChild(element);
    await settle();
    return element;
}

describe('video auto-advance timers', () => {
    afterEach(() => {
        (VideoAutoAdvance as any).PHOTO_MS = PHOTO_MS;
        (VideoAutoAdvance as any).UNAVAILABLE_MS = UNAVAILABLE_MS;
    });

    it('ends a playing TikTok photo post after the photo timeout', async () => {
        (VideoAutoAdvance as any).PHOTO_MS = SHORT_PHOTO_MS;
        const element = await mountVideo({
            item: item(1, {
                title: 'Photo post',
                videoUrl: 'https://www.tiktok.com/@user/photo/7123456789012345678',
            }),
            active: true,
            autoAdvance: true,
        });
        element.handleParsedMessage({ type: 'playing' });

        const ended = waitForEvent(element, 'playback-ended');
        await ended;
        expect(element.naturalEnded).to.equal(true);
        element.remove();
    });

    it('ends an unavailable native video after the stall timeout', async () => {
        (VideoAutoAdvance as any).UNAVAILABLE_MS = UNAVAILABLE_SHORT_MS;
        const element = await mountVideo({
            item: item(2, { title: 'Native', videoUrl: 'https://example.com/v.mp4' }),
            active: true,
            autoAdvance: true,
        });
        element.resolveFailed = true;

        await waitForEvent(element, 'playback-ended');
        expect(element.naturalEnded).to.equal(true);
        element.remove();
    });

    it('ends a stalled embed that never reports playback progress', async () => {
        (VideoAutoAdvance as any).UNAVAILABLE_MS = UNAVAILABLE_LONG_MS;
        const element = await mountVideo({
            item: item(ITEM_ID_3, {
                title: 'TikTok',
                videoUrl: 'https://www.tiktok.com/@user/video/1234567890',
            }),
            active: true,
            autoAdvance: true,
        });

        await waitForEvent(element, 'playback-ended');
        expect(element.naturalEnded).to.equal(true);
        element.remove();
    });

    it('cancels the stall timer when progress arrives or the slide deactivates', async () => {
        (VideoAutoAdvance as any).UNAVAILABLE_MS = UNAVAILABLE_MEDIUM_MS;
        const element = await mountVideo({
            item: item(ITEM_ID_4, {
                title: 'TikTok',
                videoUrl: 'https://www.tiktok.com/@user/video/1234567890',
            }),
            active: true,
            autoAdvance: true,
        });
        let ended = 0;
        element.addEventListener('playback-ended', () => ended++);

        element.handleParsedMessage({ type: 'time', currentTime: 1, duration: 10 });
        await settle();
        expect(element.auto.unavailableTimer, 'progress cancels the timer').to.equal(null);
        expect(ended, 'no end emitted after progress').to.equal(0);

        element.sawPlaybackProgress = false;
        await settle();
        element.active = false;
        await settle();
        expect(element.auto.unavailableTimer, 'deactivation cancels the timer').to.equal(null);
        expect(ended, 'no end emitted after deactivation').to.equal(0);
        element.remove();
    });
});
