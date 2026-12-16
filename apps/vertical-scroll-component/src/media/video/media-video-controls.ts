import type { ScrollMediaVideo } from '../media-video';
import { embedProviderForUrl, embedUrlFor } from '../../embeds';
import { setSoundOn } from '../../util/sound';

function host(h: ScrollMediaVideo): any {
    return h as any;
}

/** Tap/keyboard play-pause for the active slide's embed or native video. */
export function togglePlay(h: ScrollMediaVideo): void {
    const hh = host(h);
    if (!hh._active) return;
    const embedUrl = embedUrlFor(hh.embedSource(), hh.embedOptions());
    if (embedUrl) {
        const win = hh.iframe?.contentWindow;
        const provider = embedProviderForUrl(hh.embedSource());
        if (!win || !provider?.commandPlayer) return;
        if (hh._playing) {
            provider.commandPlayer(win, 'pause');
            hh._userPaused = true;
            hh.setPlaying(false);
        } else {
            provider.commandPlayer(win, 'play');
            hh._userPaused = false;
            hh.setPlaying(true);
        }
    } else if (hh.video) {
        if (hh.video.paused) {
            hh._userPaused = false;
            void hh.video.play().catch(() => {});
        } else {
            hh._userPaused = true;
            hh.pauseVideo();
        }
    }
}

/** Tap on the embed overlay: toggle play without paging the scroller. */
export function onEmbedTap(h: ScrollMediaVideo, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    host(h).togglePlay();
}

export function onSeekInput(h: ScrollMediaVideo, event: Event): void {
    const hh = host(h);
    event.stopPropagation();
    hh.seeking = true;
    hh.embedTime = Number((event.target as HTMLInputElement).value);
}

export function onSeekCommit(h: ScrollMediaVideo, event: Event): void {
    const hh = host(h);
    event.stopPropagation();
    const win = hh.iframe?.contentWindow;
    const provider = embedProviderForUrl(hh.embedSource());
    const seconds = Number((event.target as HTMLInputElement).value);
    hh.embedTime = seconds;
    hh.seeking = false;
    if (win && provider?.seekPlayer) provider.seekPlayer(win, seconds);
}

export function formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const whole = Math.floor(seconds);
    const mins = String(Math.floor(whole / 60));
    const secs = String(whole % 60).padStart(2, '0');
    return mins + ':' + secs;
}

/** Sound-button handler: flip the shared preference and patch this slide. */
export function onToggleSound(h: ScrollMediaVideo, event: Event): void {
    const hh = host(h);
    event.preventDefault();
    event.stopPropagation();
    const next = !hh._soundOn;
    setSoundOn(next);
    const video = hh.video;
    if (video) {
        video.muted = !next;
        if (next && hh._active && !hh._userPaused) void video.play().catch(() => {});
    }
    const win = hh.iframe?.contentWindow;
    const provider = embedProviderForUrl(hh.embedSource());
    if (win && provider?.commandPlayer) {
        provider.commandPlayer(win, next ? 'unmute' : 'mute');
    }
}

/** Record playback state and notify listeners (used by the scroller chrome). */
export function setPlaying(h: ScrollMediaVideo, next: boolean): void {
    const hh = host(h);
    if (hh._playing === next) return;
    hh.playing = next;
    hh.auto.syncPhoto();
    hh.dispatchEvent(new CustomEvent('playback-change', { detail: { playing: next }, bubbles: true, composed: true }));
}

/** Patch the seek UI in place without a re-render (which would steal focus). */
export function patchEmbedTime(h: ScrollMediaVideo, next: number): void {
    const hh = host(h);
    const input = hh.root.querySelector('.seek-input') as HTMLInputElement | null;
    if (input && document.activeElement !== input) input.value = String(next);
    const times = hh.root.querySelectorAll('.seek-time');
    if (times[0]) times[0].textContent = hh.formatTime(next);
}
