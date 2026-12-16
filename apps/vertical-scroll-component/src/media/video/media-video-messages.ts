import type { ScrollMediaVideo } from '../media-video';
import { embedProviderForUrl } from '../../embeds';
import { shouldEmitTimeEnded } from '../media';
import { playedCommands } from '../embed-playback';

const END_MARGIN_SECONDS = 1.5;

function host(h: ScrollMediaVideo): any {
    return h as any;
}

/** Apply one parsed embed-player event to the host media element. */
export function handleEmbedMessage(h: ScrollMediaVideo, parsed: any): boolean {
    const hh = host(h);
    if (!parsed) return false;
    if (parsed.type === 'ready') {
        hh.embedReady = true;
        hh.syncEmbedPlayback();
        return true;
    }
    if (parsed.type === 'playing') {
        hh.sawPlaybackProgress = true;
        hh.auto.clearUnavailableTimer();
        if (hh._userPaused) {
            hh.sendCommands(['pause']);
            hh.setPlaying(false);
            return true;
        }
        hh.setPlaying(true);
        if (hh._active) hh.sendCommands(playedCommands(hh._soundOn));
    }
    if (parsed.type === 'paused') {
        if (hh.sawPlaybackProgress) hh._userPaused = true;
        hh.setPlaying(false);
    }
    if (parsed.type === 'ended') {
        hh.setPlaying(false);
        hh.auto.emitEnded();
    }
    if (parsed.type === 'time' && !hh.seeking) {
        const previousTime = hh._embedTime;
        hh.embedTime = parsed.currentTime;
        hh.embedDuration = parsed.duration;
        hh.sawPlaybackProgress = true;
        hh.auto.clearUnavailableTimer();
        const endedByTime =
            hh._autoAdvance &&
            hh._active &&
            (shouldEmitTimeEnded(parsed.currentTime, parsed.duration) ||
                (previousTime >= parsed.duration - END_MARGIN_SECONDS &&
                    parsed.currentTime <= 1 &&
                    parsed.duration > 0));
        if (endedByTime) hh.auto.emitEnded();
    }
    return true;
}

/** Route a window message from the host's embed iframe, if it is the player. */
export function dispatchEmbedMessage(h: ScrollMediaVideo, event: MessageEvent): void {
    const hh = host(h);
    if (!hh.iframe || event.source !== hh.iframe.contentWindow) return;
    const provider = embedProviderForUrl(hh.embedSource());
    const parsed = provider?.parsePlayerMessage?.(event.data);
    if (hh.handleParsedMessage(parsed ?? null)) return;
    if (!provider?.isPlayerReadyMessage?.(event.data)) return;
    hh.embedReady = true;
    hh.syncEmbedPlayback();
}
