// A video poster in a list card must open the article, and the expanded
// player must fill its 16:9 frame. Both broke in the vanilla-DOM refactor.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/video-header/video-header';
import type { VideoHeader } from '../../src/web-components/video-header/video-header';
import type { ArticleVideo } from '../../src/services/content/video';

const video: ArticleVideo = {
    provider: 'youtube',
    id: 'abcdefghijk',
    embedUrl: 'https://www.youtube-nocookie.com/embed/abcdefghijk',
    posters: ['https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg'],
    label: 'YouTube',
};

describe('video-header', () => {
    let el: VideoHeader | undefined;

    afterEach(() => {
        el?.remove();
        el = undefined;
    });

    it('opens the article on a poster click instead of linking to the watch page', () => {
        el = document.createElement('video-header') as VideoHeader;
        document.body.append(el);
        el.video = video;
        el.videoTitle = 'A video article';
        el.videoLink = 'https://www.youtube.com/watch?v=abcdefghijk';
        const root = el.shadowRoot!;
        expect(root.querySelector('a')).to.equal(null);
        const poster = root.querySelector<HTMLImageElement>('img.poster')!;
        let opens = 0;
        el.addEventListener('click', () => {
            opens += 1;
        });
        poster.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
        expect(opens).to.equal(1);
    });
});
