import type { ScrollMediaVideo } from './media-video';
import { embedUrlFor, embedProviderForUrl, embedPosterFor } from '../embeds';
import { safeUrl } from '../util/url';

function host(h: ScrollMediaVideo): any {
    return h as any;
}

export function renderMediaVideo(h: ScrollMediaVideo): Node {
    const embedUrl = embedUrlFor(host(h).embedSource(), host(h).embedOptions());
    return embedUrl ? renderEmbed(h, embedUrl) : renderNative(h);
}

/**
 * Patch state that does not change the media DOM shape. Rebuilding the iframe
 * or <video> here would restart playback, so play/pause, sound, and progress
 * updates go through this instead of `renderMediaVideo`.
 */
export function syncMediaVideo(h: ScrollMediaVideo): void {
    const hh = host(h);
    const root = hh.root as ShadowRoot;

    const video = hh.video as HTMLVideoElement | null;
    if (video) {
        video.loop = !h.autoAdvance;
        video.muted = !h.soundOn;
        if (h.poster && video.poster !== h.poster) video.poster = h.poster;
    }

    const tap = root.querySelector('.embed-tap') as HTMLButtonElement | null;
    if (tap) tap.setAttribute('aria-label', h.playing ? 'Pause video' : 'Play video');

    root.querySelectorAll('.sound-button').forEach((node) => {
        const button = node as HTMLButtonElement;
        button.classList.toggle('on', h.soundOn);
        button.setAttribute('aria-label', h.soundOn ? 'Mute video' : 'Unmute video');
        button.innerHTML = h.soundOn ? SOUND_ON_ICON : SOUND_OFF_ICON;
    });

    syncSeekBar(h, root);
}

function syncSeekBar(h: ScrollMediaVideo, root: ShadowRoot): void {
    const hh = host(h);
    const bar = root.querySelector('.seek-bar') as HTMLElement | null;
    if (h.embedDuration <= 0) {
        bar?.remove();
        return;
    }
    if (!bar) {
        const stage = hh.stage as HTMLElement | null;
        const created = renderSeekBar(h);
        if (stage && created) stage.appendChild(created);
        return;
    }
    const input = bar.querySelector('.seek-input') as HTMLInputElement | null;
    if (input) {
        input.max = String(h.embedDuration);
        if (document.activeElement !== input) input.value = String(h.embedTime);
    }
    const times = bar.querySelectorAll('.seek-time');
    if (times[0]) times[0].textContent = hh.formatTime(h.embedTime);
    if (times[1]) times[1].textContent = hh.formatTime(h.embedDuration);
}

function renderEmbed(h: ScrollMediaVideo, embedUrl: string): Node {
    const hh = host(h);
    const videoUrl = hh.embedSource();
    const provider = embedProviderForUrl(videoUrl);
    const poster = h.item?.thumbnailUrl ?? embedPosterFor(videoUrl);

    const stage = document.createElement('div');
    stage.className = 'media-stage embed';
    hh.onStageRef(stage);

    const keepAlive = h.activated && !!provider?.commandPlayer;
    if (h.active || keepAlive) {
        stage.appendChild(
            renderEmbedFrame(
                h,
                embedUrl,
                provider?.name,
                provider?.iframeReferrerPolicy ?? 'no-referrer',
                provider?.iframeSandbox ?? null,
            ),
        );
        const controls = renderEmbedControls(h);
        if (controls instanceof DocumentFragment || controls instanceof Node) stage.appendChild(controls);
    } else {
        stage.appendChild(renderEmbedPlaceholder(poster));
    }
    return stage;
}

function renderEmbedFrame(
    h: ScrollMediaVideo,
    embedUrl: string,
    providerName: string | undefined,
    policy: string,
    sandbox: string | null,
): HTMLElement {
    const hh = host(h);
    const wrap = document.createElement('div');
    wrap.className = `embed-frame${hh.embedFrameClass()}`;

    const iframe = document.createElement('iframe');
    iframe.className = 'media-iframe';
    iframe.src = embedUrl;
    iframe.title = `${providerName ?? 'embedded'} video`;
    iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    iframe.setAttribute('scrolling', 'no');
    iframe.referrerPolicy = policy as ReferrerPolicy;
    if (sandbox) iframe.setAttribute('sandbox', sandbox);
    iframe.addEventListener('load', () => hh.onIframeLoad());
    hh.onIframeRef(iframe);

    wrap.appendChild(iframe);
    return wrap;
}

function renderEmbedControls(h: ScrollMediaVideo): Node {
    const provider = embedProviderForUrl(host(h).embedSource());
    if (!provider?.commandPlayer) return document.createComment('');
    const frag = document.createDocumentFragment();

    const tap = document.createElement('button');
    tap.className = 'embed-tap';
    tap.setAttribute('aria-label', h.playing ? 'Pause video' : 'Play video');
    tap.addEventListener('click', (e) => host(h).onEmbedTap(e));
    frag.appendChild(tap);

    const sound = document.createElement('button');
    sound.className = `sound-button${h.soundOn ? ' on' : ''}`;
    sound.setAttribute('aria-label', h.soundOn ? 'Mute video' : 'Unmute video');
    sound.innerHTML = h.soundOn ? SOUND_ON_ICON : SOUND_OFF_ICON;
    sound.addEventListener('click', (e) => host(h).onToggleSound(e));
    frag.appendChild(sound);

    const seek = renderSeekBar(h);
    if (seek) frag.appendChild(seek);
    return frag;
}

function renderSeekBar(h: ScrollMediaVideo): Node | null {
    const hh = host(h);
    if (h.embedDuration <= 0) return null;
    const bar = document.createElement('div');
    bar.className = 'seek-bar';

    const t1 = document.createElement('span');
    t1.className = 'seek-time';
    t1.textContent = hh.formatTime(h.embedTime);

    const input = document.createElement('input');
    input.className = 'seek-input';
    input.type = 'range';
    input.min = '0';
    input.max = String(h.embedDuration);
    input.step = '0.1';
    input.value = String(h.embedTime);
    input.setAttribute('aria-label', 'Seek');
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('input', (e) => hh.onSeekInput(e));
    input.addEventListener('change', (e) => hh.onSeekCommit(e));

    const t2 = document.createElement('span');
    t2.className = 'seek-time';
    t2.textContent = hh.formatTime(h.embedDuration);

    bar.append(t1, input, t2);
    return bar;
}

function renderEmbedPlaceholder(poster: string | null): Node {
    const div = document.createElement('div');
    div.className = 'embed-placeholder';
    if (poster) {
        const img = document.createElement('img');
        img.className = 'embed-poster';
        img.src = poster;
        img.alt = '';
        img.loading = 'lazy';
        div.appendChild(img);
    }
    return div;
}

function renderNativeMedia(h: ScrollMediaVideo, original: string | null): Node {
    const hh = host(h);
    if (h.resolveFailed) {
        const wrap = document.createElement('div');
        wrap.className = 'video-fallback';
        const text = document.createElement('p');
        text.className = 'fallback-text';
        text.textContent = 'Video unavailable';
        const actions = document.createElement('div');
        actions.className = 'fallback-actions';
        const retry = document.createElement('button');
        retry.className = 'fallback-button';
        retry.textContent = 'Retry';
        retry.addEventListener('click', () => hh.onRetry());
        actions.appendChild(retry);
        if (original) {
            const a = document.createElement('a');
            a.className = 'fallback-link';
            a.href = original;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = 'Open original ↗';
            actions.appendChild(a);
        }
        wrap.append(text, actions);
        return wrap;
    }
    if (h.src) {
        const video = document.createElement('video');
        video.className = 'media-video';
        video.src = h.src;
        if (h.poster) video.poster = h.poster;
        video.setAttribute('playsinline', '');
        video.loop = !h.autoAdvance;
        video.preload = 'metadata';
        video.controls = true;
        video.addEventListener('error', () => hh.onVideoError());
        video.addEventListener('ended', () => hh.onVideoEnded());
        hh.onVideoRef(video);
        return video;
    }
    const spinner = document.createElement('span');
    spinner.className = 'video-spinner';
    spinner.setAttribute('aria-label', 'Loading video');
    return spinner;
}

function renderNativeSound(h: ScrollMediaVideo): Node | null {
    if (!h.src || h.resolveFailed) return null;
    const btn = document.createElement('button');
    btn.className = `sound-button${h.soundOn ? ' on' : ''}`;
    btn.setAttribute('aria-label', h.soundOn ? 'Mute video' : 'Unmute video');
    btn.innerHTML = h.soundOn ? SOUND_ON_ICON : SOUND_OFF_ICON;
    btn.addEventListener('click', (e) => host(h).onToggleSound(e));
    return btn;
}

function renderNative(h: ScrollMediaVideo): Node {
    const original = safeUrl(h.item?.originalUrl ?? null);
    const stage = document.createElement('div');
    stage.className = 'media-stage';
    stage.appendChild(renderNativeMedia(h, original));
    const sound = renderNativeSound(h);
    if (sound) stage.appendChild(sound);
    return stage;
}

const SOUND_ON_ICON = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 8v4h3l4 3.5v-11L6 8H3Zm10.5 2a3 3 0 0 0-1.5-2.6v5.2a3 3 0 0 0 1.5-2.6Zm-1.5-5.8v1.7a4.8 4.8 0 0 1 0 8.2v1.7a6.5 6.5 0 0 0 0-11.6Z" fill="currentColor"/></svg>`;
const SOUND_OFF_ICON = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 8v4h3l4 3.5v-11L6 8H3Zm13.3-.3L15 9l-1.3-1.3-.9.9L14.1 10l-1.3 1.3.9.9L15 10.9l1.3 1.3.9-.9L15.9 10l1.3-1.3-.9-.9Z" fill="currentColor"/></svg>`;
