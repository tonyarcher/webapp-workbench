import type { ScrollMediaVideo } from '../media-video';
import { embedProviderForUrl, embedUrlFor } from '../../embeds';
import { subscribeSound } from '../../util/sound';
import type { ScrollItem } from '../../types';

function host(h: ScrollMediaVideo): any {
    return h as any;
}

export function willUpdate(h: ScrollMediaVideo, changed: ReadonlyMap<string, unknown>): void {
    const hh = host(h);
    if (!changed.has('item') && !changed.has('autoAdvance')) return;
    const prev = (changed.get('item') as ScrollItem | undefined) ?? hh._item;
    const prevAutoAdvance = changed.has('autoAdvance') ? (changed.get('autoAdvance') as boolean) : hh._autoAdvance;
    const nextEmbed = embedUrlFor(hh.embedSource(), hh.embedOptions());
    if (hh.isSameEmbed(prev, prevAutoAdvance, nextEmbed)) return;
    hh.resetPlaybackState();
    if (nextEmbed) return;
    hh.resolveNativeSource();
}

export function updated(h: ScrollMediaVideo, changed: ReadonlyMap<string, unknown>): void {
    const hh = host(h);
    if (!hh.isConnected) return;
    if (changed.has('active') || changed.has('src') || changed.has('soundOn')) {
        if (hh._active && !hh._userPaused) {
            void hh.video?.play().catch(() => {});
        } else {
            hh.pauseVideo();
        }
        hh.syncEmbedPlayback();
    }
    if (changed.has('active')) hh.applyEmbedScale();
    if (changed.has('active') && hh._active) hh.naturalEnded = false;
    const keepAlive = hh._activated && !!embedProviderForUrl(hh.embedSource())?.commandPlayer;
    if (changed.has('active') && !hh._active && !keepAlive) {
        hh.embedTime = 0;
        hh.embedDuration = 0;
    }
    if (changed.has('active') || changed.has('autoAdvance') || changed.has('item')) hh.auto.syncPhoto();
    if (
        changed.has('active') ||
        changed.has('autoAdvance') ||
        changed.has('item') ||
        changed.has('resolveFailed') ||
        changed.has('src')
    ) {
        hh.auto.syncUnavailable();
    }
}

/** Connect: subscribe to sound changes, listen for player messages, adopt live media nodes. */
export function connected(h: ScrollMediaVideo): void {
    const hh = host(h);
    hh.unsubscribeSound = subscribeSound((sound: boolean) => {
        hh.soundOn = sound;
        if (hh.video) hh.video.muted = !sound;
        hh.syncEmbedPlayback();
    });
    window.addEventListener('message', hh.onEmbedMessage);
    const live = hh.root.querySelector('video');
    if (live && !hh.video) hh.onVideoRef(live);
    const liveFrame = hh.root.querySelector('iframe.media-iframe');
    if (liveFrame && !hh.iframe) {
        hh.onIframeRef(liveFrame as HTMLIFrameElement);
        hh.onIframeLoad();
    }
}

export function disconnected(h: ScrollMediaVideo): void {
    const hh = host(h);
    hh.auto.clearAll();
    hh.unsubscribeSound?.();
    hh.unsubscribeSound = null;
    window.removeEventListener('message', hh.onEmbedMessage);
    if (hh.video && hh.videoSync) {
        hh.video.removeEventListener('play', hh.videoSync);
        hh.video.removeEventListener('pause', hh.videoSync);
    }
    hh.video = null;
    hh.videoSync = null;
    hh.iframe = null;
    hh.embedReady = false;
    hh.resolveToken++;
}
