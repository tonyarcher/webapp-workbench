import { expect } from '@esm-bundle/chai';
import '../../src/index';
import { setSoundOn } from '../../src/util/sound';
import { item, settle } from '../core/helpers';

const EMBED_TIME_LOW = 5;
const EMBED_TIME_HIGH = 8;

const YOUTUBE_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

async function mountEmbed(url = YOUTUBE_URL): Promise<any> {
    const element = document.createElement('vsc-media-video') as any;
    element.item = item(1, { title: 'Video', videoUrl: url });
    element.active = true;
    document.body.appendChild(element);
    await settle();
    return element;
}

describe('vsc-media-video playback integration', () => {
    afterEach(() => setSoundOn(false));

    it('emits playback-change from embed player messages', async () => {
        const element = await mountEmbed();
        const states: boolean[] = [];
        element.addEventListener('playback-change', (event: Event) => {
            states.push((event as CustomEvent<{ playing: boolean }>).detail.playing);
        });

        element.handleParsedMessage({ type: 'playing' });
        element.handleParsedMessage({ type: 'paused' });
        await settle();

        expect(states).to.deep.equal([true, false]);
        element.remove();
    });

    it('emits playback-ended for both embed and native end signals', async () => {
        const element = await mountEmbed();
        let ended = 0;
        element.addEventListener('playback-ended', () => ended++);

        element.handleParsedMessage({ type: 'ended' });
        await settle();
        expect(ended, 'embed ended').to.equal(1);

        element.active = false;
        await settle();
        element.active = true;
        await settle();
        element.onVideoEnded();
        await settle();
        expect(ended, 'native ended after reactivation').to.equal(2);
        element.remove();
    });

    it('updates seek times from player messages and commits a seek', async () => {
        const element = await mountEmbed();
        element.handleParsedMessage({ type: 'time', currentTime: 5, duration: 10 });
        await settle();

        const times = element.shadowRoot.querySelectorAll('.seek-time');
        expect(times[0]?.textContent).to.equal('0:05');
        expect(times[1]?.textContent).to.equal('0:10');
        expect(element.embedTime).to.equal(EMBED_TIME_LOW);

        const input = element.shadowRoot.querySelector('.seek-input') as HTMLInputElement;
        input.value = '8';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
        expect(element.embedTime, 'input updates the model').to.equal(EMBED_TIME_HIGH);
        expect(element.seeking, 'seeking is active').to.equal(true);

        input.dispatchEvent(new Event('change', { bubbles: true }));
        await settle();
        expect(element.seeking, 'change ends seeking').to.equal(false);
        element.remove();
    });

    it('ignores player time while the user drags the seek bar', async () => {
        const element = await mountEmbed();
        element.handleParsedMessage({ type: 'time', currentTime: 5, duration: 10 });
        await settle();

        const input = element.shadowRoot.querySelector('.seek-input') as HTMLInputElement;
        input.value = '8';
        element.onSeekInput({ target: input, stopPropagation() {} } as unknown as Event);
        element.handleParsedMessage({ type: 'time', currentTime: 9, duration: 10 });
        await settle();

        expect(element.embedTime, 'dragged value wins over player time').to.equal(EMBED_TIME_HIGH);
        element.remove();
    });

    it('toggles the shared sound preference and patches the sound button', async () => {
        // TikTok exposes commandPlayer, so its embed renders the sound control.
        const element = await mountEmbed('https://www.tiktok.com/@user/video/1234567890');
        const button = element.shadowRoot.querySelector('.sound-button') as HTMLButtonElement;
        expect(button.classList.contains('on')).to.equal(false);

        element.onToggleSound(new Event('click'));
        await settle();
        expect(button.classList.contains('on'), 'sound button reflects the preference').to.equal(true);
        expect(element.shadowRoot.querySelectorAll('.sound-button').length).to.equal(1);
        element.remove();
    });

    it('does not auto-unpause when playback syncs after a user pause', async () => {
        const element = await mountEmbed('https://www.tiktok.com/@user/video/1234567890');
        element.embedReady = true;
        element.handleParsedMessage({ type: 'playing' });
        await settle();
        expect(element.playing, 'playing before pause').to.equal(true);

        element.togglePlay();
        await settle();
        expect(element.playing, 'paused after tap').to.equal(false);

        // Sound-preference changes, player-ready, and load events all call
        // syncEmbedPlayback(); none of them may restart a paused clip, and
        // the pause must reach the player, not just the local state.
        const sent: string[] = [];
        const originalSend = element.sendCommands.bind(element);
        element.sendCommands = (commands: readonly string[]) => {
            sent.push(...commands);
            originalSend(commands);
        };
        element.syncEmbedPlayback();
        await settle();
        expect(element.playing, 'still paused after sync').to.equal(false);
        expect(sent, 'sync sends pause, never play').to.deep.equal(['pause']);

        sent.length = 0;
        element.handleParsedMessage({ type: 'playing' });
        await settle();
        expect(element.playing, 'loop restart does not unpause').to.equal(false);
        expect(sent, 'playing guard sends pause').to.deep.equal(['pause']);

        sent.length = 0;
        setSoundOn(true);
        await settle();
        expect(element.playing, 'still paused after sound change').to.equal(false);
        expect(sent.length, 'sound sync sends pause').to.be.greaterThan(0);
        expect(
            sent.every((c) => c === 'pause'),
            'sound sync never sends play',
        ).to.equal(true);

        element.active = false;
        await settle();
        element.active = true;
        await settle();
        expect(element.playing, 'reactivation plays again').to.equal(true);
        element.remove();
    });

    it('marks a native control-bar pause as a user pause', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(2, { title: 'Native', videoUrl: 'https://example.com/v.mp4' });
        element.active = true;
        element.onVideoError = () => {};
        document.body.appendChild(element);
        await settle();
        const video = element.shadowRoot.querySelector('video') as HTMLVideoElement;
        expect(video, 'native video renders').to.exist;
        expect(element._userPaused, 'attach alone is not a user pause').to.equal(false);

        // A real control-bar pause fires 'pause' with paused already true;
        // the test video is still loading, so shadow the getter first.
        Object.defineProperty(video, 'paused', { value: true });
        video.dispatchEvent(new Event('pause'));
        await settle();
        expect(element._userPaused, 'control-bar pause sticks').to.equal(true);

        setSoundOn(true);
        await settle();
        expect(element._userPaused, 'sound change does not clear the pause').to.equal(true);
        expect(element.playing, 'native clip stays paused').to.equal(false);
        element.remove();
    });

    it('shows a native fallback on error and recovers on retry', async function () {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(2, {
            title: 'Native',
            videoUrl: 'https://example.com/v.mp4',
            originalUrl: 'https://example.com/original',
        });
        element.active = true;
        // CI has no reliable network; this test checks rendering, not media loading.
        element.onVideoError = () => {};
        document.body.appendChild(element);
        await settle();
        expect(element.shadowRoot.querySelector('video'), 'native video renders').to.exist;

        element.resolveFailed = true;
        await settle();
        expect(element.shadowRoot.querySelector('.video-fallback')).to.exist;
        expect(element.shadowRoot.querySelector('.fallback-link')?.getAttribute('rel')).to.equal('noopener noreferrer');

        (element.shadowRoot.querySelector('.fallback-button') as HTMLButtonElement).click();
        await settle();
        expect(element.shadowRoot.querySelector('video'), 'retry restores the video').to.exist;
        element.remove();
    });
});
