import type { ScrollMediaVideo } from '../media-video';
import { embedProviderForUrl } from '../../embeds';
import { syncCommands } from '../embed-playback';
import type { EmbedCommand } from '../../embeds/types';

const VIDEO_CHROME_PX = 280;

function host(h: ScrollMediaVideo): any {
    return h as any;
}

export function onIframeRef(h: ScrollMediaVideo, iframe: HTMLIFrameElement | null): void {
    const hh = host(h);
    if (iframe === hh.iframe) return;
    hh.iframe = iframe;
    hh.embedReady = false;
    if (iframe) {
        hh.applyEmbedScale();
        hh.syncEmbedPlayback();
    }
}

export function onStageRef(h: ScrollMediaVideo, stage: HTMLElement | null): void {
    const hh = host(h);
    if (stage === hh.stage) return;
    hh.stage = stage;
    hh.applyEmbedScale();
}

/** Pause without marking it as a user pause: the sync listener clears the sentinel. */
export function pauseVideo(h: ScrollMediaVideo): void {
    const hh = host(h);
    if (!hh.video) return;
    hh._programmaticPause = true;
    hh.video.pause();
}

export function onVideoRef(h: ScrollMediaVideo, video: HTMLVideoElement | null): void {
    const hh = host(h);
    if (hh.video && hh.videoSync) {
        hh.video.removeEventListener('play', hh.videoSync);
        hh.video.removeEventListener('pause', hh.videoSync);
    }
    hh.video = video;
    hh.videoSync = null;
    if (video) {
        video.muted = !hh._soundOn;
        const applyState = (fromEvent: boolean): void => {
            if (!hh.isConnected) return;
            if (!video.paused) {
                hh.sawPlaybackProgress = true;
                hh.auto.clearUnavailableTimer();
                hh._userPaused = false;
            } else if (fromEvent && !hh._programmaticPause) {
                hh._userPaused = true;
            }
            hh._programmaticPause = false;
            hh.setPlaying(!video.paused);
        };
        const sync = (): void => applyState(true);
        hh.videoSync = sync;
        video.addEventListener('play', sync);
        video.addEventListener('pause', sync);
        applyState(false);
        if (hh._active && hh.isConnected && !hh._userPaused) void video.play().catch(() => {});
    }
}

export function applyEmbedScale(h: ScrollMediaVideo): void {
    const hh = host(h);
    const iframe = hh.iframe;
    const stage = hh.stage;
    const aspect = embedProviderForUrl(hh.embedSource())?.iframeAspect;
    if (!iframe || !stage || !aspect || stage.clientHeight === 0) return;
    const CARD_WIDTH = 325;
    const videoHeight = CARD_WIDTH / aspect;
    const iframeHeight = videoHeight + VIDEO_CHROME_PX;
    const scale = Math.min(stage.clientHeight / videoHeight, stage.clientWidth / CARD_WIDTH);
    iframe.style.width = `${CARD_WIDTH}px`;
    iframe.style.height = `${iframeHeight}px`;
    iframe.style.transform = `translateX(-50%) scale(${scale})`;
}

export function sendCommands(h: ScrollMediaVideo, commands: readonly EmbedCommand[]): void {
    const hh = host(h);
    const win = hh.iframe?.contentWindow;
    const provider = embedProviderForUrl(hh.embedSource());
    if (!win || !provider?.commandPlayer) return;
    for (const command of commands) provider.commandPlayer(win, command);
}

export function onIframeLoad(h: ScrollMediaVideo): void {
    const hh = host(h);
    hh.embedReady = true;
    hh.syncEmbedPlayback();
}

export function onVideoEnded(h: ScrollMediaVideo): void {
    const hh = host(h);
    hh.setPlaying(false);
    hh.auto.emitEnded();
}

export function syncEmbedPlayback(h: ScrollMediaVideo): void {
    const hh = host(h);
    const provider = embedProviderForUrl(hh.embedSource());
    if (!hh.iframe?.contentWindow || !provider?.commandPlayer || !hh.embedReady) return;
    if (hh._active && hh._userPaused) {
        hh.sendCommands(['pause']);
        hh.setPlaying(false);
        return;
    }
    hh.sendCommands(syncCommands(hh._active, hh._soundOn));
    hh.setPlaying(hh._active);
}
