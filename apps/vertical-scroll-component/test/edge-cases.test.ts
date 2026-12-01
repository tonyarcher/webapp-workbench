import { expect } from '@esm-bundle/chai';
import '../src/index';
import { setSoundOn } from '../src/sound';
import { item } from './helpers';

// Renders are queued as microtasks; flush them without relying on rAF.
async function flush(): Promise<void> {
    for (let i = 0; i < 8; i++) await Promise.resolve();
}

const TIKTOK = 'https://www.tiktok.com/@user/video/1234567890';
const INSTAGRAM = 'https://www.instagram.com/reel/CxYz123AbCd/';

describe('vsc-media-video edge paths', () => {
    afterEach(() => setSoundOn(false));

    it('formats invalid and multi-digit times', async () => {
        const element = document.createElement('vsc-media-video') as any;
        document.body.appendChild(element);
        expect(element.formatTime(Number.NaN)).to.equal('0:00');
        expect(element.formatTime(-5)).to.equal('0:00');
        expect(element.formatTime(65)).to.equal('1:05');
        element.remove();
    });

    it('walks candidate sources on native video errors', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(1, { title: 'Native', videoUrl: 'https://example.com/v.mp4' });
        element.active = true;
        document.body.appendChild(element);
        await flush();

        element.candidates = ['https://a.example/v.mp4', 'https://b.example/v.mp4', 'https://c.example/v.mp4'];
        element.onVideoError();
        expect(element.candidates[0]).to.equal('https://b.example/v.mp4');
        expect(element.src).to.equal('https://b.example/v.mp4');
        element.onVideoError();
        expect(element.candidates[0]).to.equal('https://c.example/v.mp4');
        element.onVideoError();
        expect(element.resolveFailed, 'falls back after candidates run out').to.equal(true);
        element.remove();
    });

    it('marks a video with no source as failed on retry', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(2, { title: 'No source' });
        document.body.appendChild(element);
        await flush();
        element.onRetry();
        expect(element.src).to.equal(null);
        expect(element.resolveFailed).to.equal(true);
        element.remove();
    });

    it('computes embed frame classes per provider', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(3, { title: 'TikTok', videoUrl: TIKTOK });
        expect(element.embedFrameClass()).to.equal(' portrait');
        element.item = item(4, { title: 'Instagram', videoUrl: INSTAGRAM });
        expect(element.embedFrameClass()).to.equal(' portrait');
        element.item = item(5, { title: 'YT', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
        expect(element.embedFrameClass()).to.equal('');
        element.remove();
    });

    it('renders a poster placeholder while an embed is inactive', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(6, {
            title: 'YT',
            videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            thumbnailUrl: 'https://example.com/poster.jpg',
        });
        document.body.appendChild(element);
        await flush();

        expect(element.shadowRoot.querySelector('.embed-placeholder')).to.exist;
        expect(element.shadowRoot.querySelector('.embed-poster')?.getAttribute('src')).to.equal(
            'https://example.com/poster.jpg',
        );
        expect(element.shadowRoot.querySelector('iframe')).to.equal(null);
        element.remove();
    });

    it('keeps an activated embed iframe mounted when deactivated', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(7, {
            title: 'TikTok',
            videoUrl: 'https://www.tiktok.com/@user/video/1234567890123456789',
        });
        element.active = true;
        document.body.appendChild(element);
        await flush();

        const iframe = element.shadowRoot.querySelector('iframe.media-iframe');
        expect(iframe, 'active embed renders iframe').to.exist;

        element.active = false;
        await flush();

        expect(element.shadowRoot.querySelector('iframe.media-iframe'), 'deactivated embed keeps iframe').to.equal(
            iframe,
        );
        expect(element.shadowRoot.querySelector('.embed-placeholder')).to.equal(null);
        element.remove();
    });

    it('tears down non-scriptable embeds on deactivation to avoid audio leaks', async () => {
        const element = document.createElement('vsc-media-video') as any;
        element.item = item(8, {
            title: 'YouTube',
            videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            thumbnailUrl: 'https://example.com/poster.jpg',
        });
        element.active = true;
        document.body.appendChild(element);
        await flush();

        expect(element.shadowRoot.querySelector('iframe.media-iframe'), 'active YouTube renders iframe').to.exist;

        element.active = false;
        await flush();

        expect(element.shadowRoot.querySelector('iframe.media-iframe'), 'deactivated YouTube removes iframe').to.equal(
            null,
        );
        expect(element.shadowRoot.querySelector('.embed-placeholder')).to.exist;
        element.remove();
    });
});
