import type { ScrollMediaVideo } from '../media-video';
import { resolveVideoUrl } from '../media';
import { embedProviderForUrl, embedUrlFor, embedPosterFor } from '../../embeds';
import { safeUrl } from '../../util/url';
import { renderMediaVideo, syncMediaVideo } from '../media-video-render';
import type { ScrollItem } from '../../types';

function host(h: ScrollMediaVideo): any {
    return h as any;
}

export function embedSource(h: ScrollMediaVideo): string | null {
    const hh = host(h);
    return hh._item?.videoUrl ?? hh._item?.url ?? null;
}

export function embedOptions(h: ScrollMediaVideo): { loop: boolean } {
    const hh = host(h);
    return { loop: !hh._autoAdvance };
}

export function isSameEmbed(
    _h: ScrollMediaVideo,
    prev: ScrollItem | undefined,
    prevAutoAdvance: boolean,
    nextEmbed: string | null,
): boolean {
    const prevEmbed = embedUrlFor(prev?.videoUrl ?? prev?.url ?? null, { loop: !prevAutoAdvance });
    return !!prevEmbed && prevEmbed === nextEmbed;
}

export function resetPlaybackState(h: ScrollMediaVideo): void {
    const hh = host(h);
    hh.auto.reset();
    hh.src = null;
    hh.poster = null;
    hh.candidates = [];
    hh.resolveFailed = false;
    hh.embedReady = false;
    hh._activated = hh._active;
    hh._userPaused = false;
    hh.playing = false;
    hh.embedTime = 0;
    hh.embedDuration = 0;
    hh.naturalEnded = false;
    hh.sawPlaybackProgress = false;
}

export function resolveNativeSource(h: ScrollMediaVideo): void {
    const hh = host(h);
    const token = ++hh.resolveToken;
    const resolved = resolveVideoUrl(hh._item?.videoUrl ?? hh._item?.url ?? null);
    if (token !== hh.resolveToken) return;
    hh.src = resolved.src;
    hh.poster = resolved.poster;
    hh.candidates = resolved.candidates;
    hh.resolveFailed = resolved.src === null;
}

export function onVideoError(h: ScrollMediaVideo): void {
    const hh = host(h);
    if (hh._candidates.length > 1) {
        const next = hh._candidates.slice(1);
        hh.candidates = next;
        hh.src = next[0] ?? null;
        return;
    }
    hh.resolveFailed = true;
    hh.auto.syncUnavailable();
}

export function onRetry(h: ScrollMediaVideo): void {
    const hh = host(h);
    hh.auto.clearUnavailableTimer();
    hh.resolveFailed = false;
    hh.src = null;
    hh.candidates = [];
    const token = ++hh.resolveToken;
    const resolved = resolveVideoUrl(hh._item?.videoUrl ?? null);
    if (token !== hh.resolveToken) return;
    hh.src = resolved.src;
    hh.poster = resolved.poster;
    hh.candidates = resolved.candidates;
    hh.resolveFailed = resolved.src === null;
    hh.auto.syncUnavailable();
}

export function embedFrameClass(h: ScrollMediaVideo): string {
    const hh = host(h);
    const provider = embedProviderForUrl(hh.embedSource());
    const framed = provider?.iframeAspect ? ' framed' : '';
    const portrait = provider?.name === 'tiktok' || provider?.name === 'instagram' ? ' portrait' : '';
    return `${framed}${portrait}`;
}
/**
 * Describes the DOM shape this element needs. Progress, sound, play, and
 * active state do not change it, so those updates patch the existing media
 * nodes instead of rebuilding the iframe/video and restarting playback.
 * Once a scriptable embed has been activated it keeps its iframe; tearing it
 * down on deactivation would restart the clip on the next scroll back.
 * Embeds without commandPlayer cannot be paused, so they fall back to the
 * old teardown-on-deactivate behavior to avoid leaking audio.
 */
export function renderSignature(h: ScrollMediaVideo): string {
    const hh = host(h);
    const embedUrl = embedUrlFor(hh.embedSource(), hh.embedOptions());
    if (embedUrl) {
        const poster = hh._item?.thumbnailUrl ?? embedPosterFor(hh.embedSource());
        const provider = embedProviderForUrl(hh.embedSource());
        const keepAlive = hh._activated && !!provider?.commandPlayer;
        const showFrame = hh._active || keepAlive;
        return showFrame ? `embed|frame|${embedUrl}` : `embed|poster|${embedUrl}|${poster ?? ''}`;
    }
    if (hh._resolveFailed) return `failed|${safeUrl(hh._item?.originalUrl ?? null) ?? ''}`;
    if (hh._src) return `native|${hh._src}|${hh._poster ?? ''}`;
    return 'loading';
}

/** Rebuild the media DOM only when its shape signature changes. */
export function renderMedia(h: ScrollMediaVideo): void {
    const hh = host(h);
    const signature = renderSignature(h);
    if (signature !== hh.renderedSignature) {
        hh.renderedSignature = signature;
        hh.setContent(renderMediaVideo(h));
        return;
    }
    syncMediaVideo(h);
}
