import { VscElement } from '../element';
import { resolveVideoUrl, shouldEmitTimeEnded } from './media';
import { embedProviderForUrl, embedUrlFor, embedPosterFor } from '../embeds';
import { playedCommands, syncCommands } from './embed-playback';
import { VideoAutoAdvance } from './media-video-auto-advance';
import type { EmbedCommand } from '../embeds/types';

import { getSoundOn, setSoundOn, subscribeSound } from '../util/sound';
import { safeUrl } from '../util/url';
import type { ScrollItem } from '../types';
import styles from './media-video.css?inline';
import { renderMediaVideo, syncMediaVideo } from './media-video-render';

const VIDEO_CHROME_PX = 280;
const END_MARGIN_SECONDS = 1.5;

export class ScrollMediaVideo extends VscElement {
    static override styles = styles;

    public _item!: ScrollItem;
    public _active = false;
    public _activated = false;
    public _autoAdvance = false;

    public _soundOn = getSoundOn();
    public _src: string | null = null;
    public _poster: string | null = null;
    public _candidates: string[] = [];
    public _resolveFailed = false;
    public _playing = false;
    public _userPaused = false;
    public _programmaticPause = false;
    public _embedTime = 0;
    public _embedDuration = 0;

    public video: HTMLVideoElement | null = null;
    public videoSync: (() => void) | null = null;
    public iframe: HTMLIFrameElement | null = null;
    public stage: HTMLElement | null = null;
    public embedReady = false;
    public unsubscribeSound: (() => void) | null = null;
    public resolveToken = 0;
    naturalEnded = false;
    sawPlaybackProgress = false;
    public seeking = false;
    private renderedSignature = '';
    public readonly auto = new VideoAutoAdvance(this as any);

    get item(): ScrollItem {
        return this._item;
    }
    set item(next: ScrollItem) {
        if (this._item === next) return;
        const old = this._item;
        this._item = next;
        this.invalidate('item', old);
    }

    get active(): boolean {
        return this._active;
    }
    set active(next: boolean) {
        if (this._active === next) return;
        const old = this._active;
        this._active = next;
        if (next) {
            this._activated = true;
            this._userPaused = false;
        }
        this.invalidate('active', old);
    }

    get activated(): boolean {
        return this._activated;
    }

    get autoAdvance(): boolean {
        return this._autoAdvance;
    }
    set autoAdvance(next: boolean) {
        if (this._autoAdvance === next) return;
        const old = this._autoAdvance;
        this._autoAdvance = next;
        this.invalidate('autoAdvance', old);
    }

    get soundOn(): boolean {
        return this._soundOn;
    }
    set soundOn(next: boolean) {
        if (this._soundOn === next) return;
        const old = this._soundOn;
        this._soundOn = next;
        this.invalidate('soundOn', old);
    }

    get src(): string | null {
        return this._src;
    }
    set src(next: string | null) {
        const old = this._src;
        this._src = next;
        this.invalidate('src', old);
    }

    get poster(): string | null {
        return this._poster;
    }
    set poster(next: string | null) {
        const old = this._poster;
        this._poster = next;
        this.invalidate('poster', old);
    }

    get candidates(): string[] {
        return this._candidates;
    }
    set candidates(next: string[]) {
        const old = this._candidates;
        this._candidates = next;
        this.invalidate('candidates', old);
    }

    get resolveFailed(): boolean {
        return this._resolveFailed;
    }
    set resolveFailed(next: boolean) {
        const old = this._resolveFailed;
        this._resolveFailed = next;
        this.invalidate('resolveFailed', old);
    }

    get playing(): boolean {
        return this._playing;
    }
    set playing(next: boolean) {
        if (this._playing === next) return;
        const old = this._playing;
        this._playing = next;
        this.invalidate('playing', old);
    }

    get embedTime(): number {
        return this._embedTime;
    }
    set embedTime(next: number) {
        this._embedTime = next;
        // Avoid a full re-render while dragging the seek bar: updating the
        // value here would rebuild the input and steal focus.
        const input = this.root.querySelector('.seek-input') as HTMLInputElement | null;
        if (input && document.activeElement !== input) input.value = String(next);
        const times = this.root.querySelectorAll('.seek-time');
        if (times[0]) times[0].textContent = this.formatTime(next);
    }

    get embedDuration(): number {
        return this._embedDuration;
    }
    set embedDuration(next: number) {
        if (this._embedDuration === next) return;
        const old = this._embedDuration;
        this._embedDuration = next;
        this.invalidate('embedDuration', old);
    }

    public setPlaying(next: boolean): void {
        if (this._playing === next) return;
        this.playing = next;
        this.auto.syncPhoto();
        this.dispatchEvent(
            new CustomEvent('playback-change', { detail: { playing: next }, bubbles: true, composed: true }),
        );
    }

    togglePlay(): void {
        if (!this._active) return;
        const embedUrl = embedUrlFor(this.embedSource(), this.embedOptions());
        if (embedUrl) {
            const win = this.iframe?.contentWindow;
            const provider = embedProviderForUrl(this.embedSource());
            if (!win || !provider?.commandPlayer) return;
            if (this._playing) {
                provider.commandPlayer(win, 'pause');
                this._userPaused = true;
                this.setPlaying(false);
            } else {
                provider.commandPlayer(win, 'play');
                this._userPaused = false;
                this.setPlaying(true);
            }
        } else if (this.video) {
            if (this.video.paused) {
                this._userPaused = false;
                void this.video.play().catch(() => {});
            } else {
                this._userPaused = true;
                this.pauseVideo();
            }
        }
    }

    override connectedCallback(): void {
        super.connectedCallback();
        this.unsubscribeSound = subscribeSound((sound) => {
            this.soundOn = sound;
            if (this.video) this.video.muted = !sound;
            this.syncEmbedPlayback();
        });
        window.addEventListener('message', this.onEmbedMessage);
        const live = this.root.querySelector('video');
        if (live && !this.video) this.onVideoRef(live);
        const liveFrame = this.root.querySelector('iframe.media-iframe');
        if (liveFrame && !this.iframe) {
            this.onIframeRef(liveFrame as HTMLIFrameElement);
            this.onIframeLoad();
        }
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.auto.clearAll();
        this.unsubscribeSound?.();
        this.unsubscribeSound = null;
        window.removeEventListener('message', this.onEmbedMessage);
        if (this.video && this.videoSync) {
            this.video.removeEventListener('play', this.videoSync);
            this.video.removeEventListener('pause', this.videoSync);
        }
        this.video = null;
        this.videoSync = null;
        this.iframe = null;
        this.embedReady = false;
        this.resolveToken++;
    }

    embedSource(): string | null {
        return this._item?.videoUrl ?? this._item?.url ?? null;
    }

    embedOptions(): { loop: boolean } {
        return { loop: !this._autoAdvance };
    }

    public isSameEmbed(prev: ScrollItem | undefined, prevAutoAdvance: boolean, nextEmbed: string | null): boolean {
        const prevEmbed = embedUrlFor(prev?.videoUrl ?? prev?.url ?? null, { loop: !prevAutoAdvance });
        return !!prevEmbed && prevEmbed === nextEmbed;
    }

    public resetPlaybackState(): void {
        this.auto.reset();
        this.src = null;
        this.poster = null;
        this.candidates = [];
        this.resolveFailed = false;
        this.embedReady = false;
        this._activated = this._active;
        this._userPaused = false;
        this.playing = false;
        this.embedTime = 0;
        this.embedDuration = 0;
        this.naturalEnded = false;
        this.sawPlaybackProgress = false;
    }

    public resolveNativeSource(): void {
        const token = ++this.resolveToken;
        const resolved = resolveVideoUrl(this._item?.videoUrl ?? this._item?.url ?? null);
        if (token !== this.resolveToken) return;
        this.src = resolved.src;
        this.poster = resolved.poster;
        this.candidates = resolved.candidates;
        this.resolveFailed = resolved.src === null;
    }

    protected override willUpdate(changed: ReadonlyMap<string, unknown>): void {
        if (!changed.has('item') && !changed.has('autoAdvance')) return;
        const prev = (changed.get('item') as ScrollItem | undefined) ?? this._item;
        const prevAutoAdvance = changed.has('autoAdvance')
            ? (changed.get('autoAdvance') as boolean)
            : this._autoAdvance;
        const nextEmbed = embedUrlFor(this.embedSource(), this.embedOptions());
        if (this.isSameEmbed(prev, prevAutoAdvance, nextEmbed)) return;
        this.resetPlaybackState();
        if (nextEmbed) return;
        this.resolveNativeSource();
    }

    protected override updated(changed: ReadonlyMap<string, unknown>): void {
        if (!this.isConnected) return;
        if (changed.has('active') || changed.has('src') || changed.has('soundOn')) {
            if (this._active && !this._userPaused) {
                void this.video?.play().catch(() => {});
            } else {
                this.pauseVideo();
            }
            this.syncEmbedPlayback();
        }
        if (changed.has('active')) this.applyEmbedScale();
        if (changed.has('active') && this._active) this.naturalEnded = false;
        const keepAlive = this._activated && !!embedProviderForUrl(this.embedSource())?.commandPlayer;
        if (changed.has('active') && !this._active && !keepAlive) {
            this.embedTime = 0;
            this.embedDuration = 0;
        }
        if (changed.has('active') || changed.has('autoAdvance') || changed.has('item')) this.auto.syncPhoto();
        if (
            changed.has('active') ||
            changed.has('autoAdvance') ||
            changed.has('item') ||
            changed.has('resolveFailed') ||
            changed.has('src')
        ) {
            this.auto.syncUnavailable();
        }
    }

    public onIframeRef(iframe: HTMLIFrameElement | null): void {
        if (iframe === this.iframe) return;
        this.iframe = iframe;
        this.embedReady = false;
        if (iframe) {
            this.applyEmbedScale();
            this.syncEmbedPlayback();
        }
    }

    public onStageRef(stage: HTMLElement | null): void {
        if (stage === this.stage) return;
        this.stage = stage;
        this.applyEmbedScale();
    }

    /** Pause without marking it as a user pause: the sync listener clears the sentinel. */
    private pauseVideo(): void {
        if (!this.video) return;
        this._programmaticPause = true;
        this.video.pause();
    }

    public onVideoRef(video: HTMLVideoElement | null): void {
        if (this.video && this.videoSync) {
            this.video.removeEventListener('play', this.videoSync);
            this.video.removeEventListener('pause', this.videoSync);
        }
        this.video = video;
        this.videoSync = null;
        if (video) {
            video.muted = !this._soundOn;
            const applyState = (fromEvent: boolean): void => {
                if (!this.isConnected) return;
                if (!video.paused) {
                    this.sawPlaybackProgress = true;
                    this.auto.clearUnavailableTimer();
                    this._userPaused = false;
                } else if (fromEvent && !this._programmaticPause) {
                    this._userPaused = true;
                }
                this._programmaticPause = false;
                this.setPlaying(!video.paused);
            };
            const sync = (): void => applyState(true);
            this.videoSync = sync;
            video.addEventListener('play', sync);
            video.addEventListener('pause', sync);
            applyState(false);
            if (this._active && this.isConnected && !this._userPaused) void video.play().catch(() => {});
        }
    }

    public applyEmbedScale(): void {
        const iframe = this.iframe;
        const stage = this.stage;
        const aspect = embedProviderForUrl(this.embedSource())?.iframeAspect;
        if (!iframe || !stage || !aspect || stage.clientHeight === 0) return;
        const CARD_WIDTH = 325;
        const videoHeight = CARD_WIDTH / aspect;
        const iframeHeight = videoHeight + VIDEO_CHROME_PX;
        const scale = Math.min(stage.clientHeight / videoHeight, stage.clientWidth / CARD_WIDTH);
        iframe.style.width = `${CARD_WIDTH}px`;
        iframe.style.height = `${iframeHeight}px`;
        iframe.style.transform = `translateX(-50%) scale(${scale})`;
    }

    public sendCommands(commands: readonly EmbedCommand[]): void {
        const win = this.iframe?.contentWindow;
        const provider = embedProviderForUrl(this.embedSource());
        if (!win || !provider?.commandPlayer) return;
        for (const command of commands) provider.commandPlayer(win, command);
    }

    public handleParsedMessage(parsed: any): boolean {
        if (!parsed) return false;
        if (parsed.type === 'ready') {
            this.embedReady = true;
            this.syncEmbedPlayback();
            return true;
        }
        if (parsed.type === 'playing') {
            this.sawPlaybackProgress = true;
            this.auto.clearUnavailableTimer();
            if (this._userPaused) {
                this.sendCommands(['pause']);
                this.setPlaying(false);
                return true;
            }
            this.setPlaying(true);
            if (this._active) this.sendCommands(playedCommands(this._soundOn));
        }
        if (parsed.type === 'paused') {
            if (this.sawPlaybackProgress) this._userPaused = true;
            this.setPlaying(false);
        }
        if (parsed.type === 'ended') {
            this.setPlaying(false);
            this.auto.emitEnded();
        }
        if (parsed.type === 'time' && !this.seeking) {
            const previousTime = this._embedTime;
            this.embedTime = parsed.currentTime;
            this.embedDuration = parsed.duration;
            this.sawPlaybackProgress = true;
            this.auto.clearUnavailableTimer();
            const endedByTime =
                this._autoAdvance &&
                this._active &&
                (shouldEmitTimeEnded(parsed.currentTime, parsed.duration) ||
                    (previousTime >= parsed.duration - END_MARGIN_SECONDS &&
                        parsed.currentTime <= 1 &&
                        parsed.duration > 0));
            if (endedByTime) this.auto.emitEnded();
        }
        return true;
    }

    public onEmbedMessage = (event: MessageEvent): void => {
        if (!this.iframe || event.source !== this.iframe.contentWindow) return;
        const provider = embedProviderForUrl(this.embedSource());
        const parsed = provider?.parsePlayerMessage?.(event.data);
        if (this.handleParsedMessage(parsed ?? null)) return;
        if (!provider?.isPlayerReadyMessage?.(event.data)) return;
        this.embedReady = true;
        this.syncEmbedPlayback();
    };

    public onIframeLoad(): void {
        this.embedReady = true;
        this.syncEmbedPlayback();
    }

    public onVideoEnded(): void {
        this.setPlaying(false);
        this.auto.emitEnded();
    }

    public syncEmbedPlayback(): void {
        const provider = embedProviderForUrl(this.embedSource());
        if (!this.iframe?.contentWindow || !provider?.commandPlayer || !this.embedReady) return;
        if (this._active && this._userPaused) {
            this.sendCommands(['pause']);
            this.setPlaying(false);
            return;
        }
        this.sendCommands(syncCommands(this._active, this._soundOn));
        this.setPlaying(this._active);
    }

    public onVideoError(): void {
        if (this._candidates.length > 1) {
            const next = this._candidates.slice(1);
            this.candidates = next;
            this.src = next[0] ?? null;
            return;
        }
        this.resolveFailed = true;
        this.auto.syncUnavailable();
    }

    public onRetry(): void {
        this.auto.clearUnavailableTimer();
        this.resolveFailed = false;
        this.src = null;
        this.candidates = [];
        const token = ++this.resolveToken;
        const resolved = resolveVideoUrl(this._item?.videoUrl ?? null);
        if (token !== this.resolveToken) return;
        this.src = resolved.src;
        this.poster = resolved.poster;
        this.candidates = resolved.candidates;
        this.resolveFailed = resolved.src === null;
        this.auto.syncUnavailable();
    }

    public onEmbedTap(event: Event): void {
        event.preventDefault();
        event.stopPropagation();
        this.togglePlay();
    }

    public onSeekInput(event: Event): void {
        event.stopPropagation();
        this.seeking = true;
        this.embedTime = Number((event.target as HTMLInputElement).value);
    }

    public onSeekCommit(event: Event): void {
        event.stopPropagation();
        const win = this.iframe?.contentWindow;
        const provider = embedProviderForUrl(this.embedSource());
        const seconds = Number((event.target as HTMLInputElement).value);
        this.embedTime = seconds;
        this.seeking = false;
        if (win && provider?.seekPlayer) provider.seekPlayer(win, seconds);
    }

    public formatTime(seconds: number): string {
        if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
        const whole = Math.floor(seconds);
        return `${Math.floor(whole / 60)}:${(whole % 60).toString().padStart(2, '0')}`;
    }

    public onToggleSound(event: Event): void {
        event.preventDefault();
        event.stopPropagation();
        const next = !this._soundOn;
        setSoundOn(next);
        const video = this.video;
        if (video) {
            video.muted = !next;
            if (next && this._active && !this._userPaused) void video.play().catch(() => {});
        }
        const win = this.iframe?.contentWindow;
        const provider = embedProviderForUrl(this.embedSource());
        if (win && provider?.commandPlayer) {
            provider.commandPlayer(win, next ? 'unmute' : 'mute');
        }
    }

    public embedFrameClass(): string {
        const provider = embedProviderForUrl(this.embedSource());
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
    private renderSignature(): string {
        const embedUrl = embedUrlFor(this.embedSource(), this.embedOptions());
        if (embedUrl) {
            const poster = this._item?.thumbnailUrl ?? embedPosterFor(this.embedSource());
            const provider = embedProviderForUrl(this.embedSource());
            const keepAlive = this._activated && !!provider?.commandPlayer;
            const showFrame = this._active || keepAlive;
            return showFrame ? `embed|frame|${embedUrl}` : `embed|poster|${embedUrl}|${poster ?? ''}`;
        }
        if (this._resolveFailed) return `failed|${safeUrl(this._item?.originalUrl ?? null) ?? ''}`;
        if (this._src) return `native|${this._src}|${this._poster ?? ''}`;
        return 'loading';
    }

    protected override render(): void {
        const signature = this.renderSignature();
        if (signature !== this.renderedSignature) {
            this.renderedSignature = signature;
            this.setContent(renderMediaVideo(this));
            return;
        }
        syncMediaVideo(this);
    }
}

customElements.define('vsc-media-video', ScrollMediaVideo);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-media-video': ScrollMediaVideo;
    }
}
