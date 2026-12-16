import { VscElement } from '../element';
import { handleEmbedMessage, dispatchEmbedMessage } from './video/media-video-messages';
import {
    togglePlay,
    onEmbedTap,
    onSeekInput,
    onSeekCommit,
    formatTime,
    onToggleSound,
    setPlaying,
    patchEmbedTime,
} from './video/media-video-controls';
import {
    onIframeRef,
    onStageRef,
    pauseVideo,
    onVideoRef,
    applyEmbedScale,
    sendCommands,
    onIframeLoad,
    onVideoEnded,
    syncEmbedPlayback,
} from './video/media-video-playback';
import {
    embedSource,
    embedOptions,
    isSameEmbed,
    resetPlaybackState,
    resolveNativeSource,
    onVideoError,
    onRetry,
    embedFrameClass,
    renderMedia,
} from './video/media-video-source';
import { connected, disconnected, willUpdate, updated } from './video/media-video-lifecycle';
import { VideoAutoAdvance } from './media-video-auto-advance';
import type { EmbedCommand } from '../embeds/types';

import { getSoundOn } from '../util/sound';
import type { ScrollItem } from '../types';
import styles from './media-video.css?inline';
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
    renderedSignature = '';
    public readonly auto = new VideoAutoAdvance(this as any);

    private assign(field: string, name: string, next: unknown): boolean {
        const self = this as any;
        if (self[field] === next) return false;
        const old = self[field];
        self[field] = next;
        this.invalidate(name, old);
        return true;
    }

    get item(): ScrollItem {
        return this._item;
    }
    set item(next: ScrollItem) {
        this.assign('_item', 'item', next);
    }

    get active(): boolean {
        return this._active;
    }
    set active(next: boolean) {
        if (!this.assign('_active', 'active', next)) return;
        if (next) {
            this._activated = true;
            this._userPaused = false;
        }
    }

    get activated(): boolean {
        return this._activated;
    }

    get autoAdvance(): boolean {
        return this._autoAdvance;
    }
    set autoAdvance(next: boolean) {
        this.assign('_autoAdvance', 'autoAdvance', next);
    }

    get soundOn(): boolean {
        return this._soundOn;
    }
    set soundOn(next: boolean) {
        this.assign('_soundOn', 'soundOn', next);
    }

    get src(): string | null {
        return this._src;
    }
    set src(next: string | null) {
        this.assign('_src', 'src', next);
    }

    get poster(): string | null {
        return this._poster;
    }
    set poster(next: string | null) {
        this.assign('_poster', 'poster', next);
    }

    get candidates(): string[] {
        return this._candidates;
    }
    set candidates(next: string[]) {
        this.assign('_candidates', 'candidates', next);
    }

    get resolveFailed(): boolean {
        return this._resolveFailed;
    }
    set resolveFailed(next: boolean) {
        this.assign('_resolveFailed', 'resolveFailed', next);
    }

    get playing(): boolean {
        return this._playing;
    }
    set playing(next: boolean) {
        this.assign('_playing', 'playing', next);
    }

    get embedTime(): number {
        return this._embedTime;
    }
    set embedTime(next: number) {
        this._embedTime = next;
        patchEmbedTime(this, next);
    }

    get embedDuration(): number {
        return this._embedDuration;
    }
    set embedDuration(next: number) {
        this.assign('_embedDuration', 'embedDuration', next);
    }

    public setPlaying(next: boolean): void {
        setPlaying(this, next);
    }

    togglePlay(): void {
        togglePlay(this);
    }

    override connectedCallback(): void {
        super.connectedCallback();
        connected(this);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        disconnected(this);
    }

    embedSource(): string | null {
        return embedSource(this);
    }

    embedOptions(): { loop: boolean } {
        return embedOptions(this);
    }

    public isSameEmbed(prev: ScrollItem | undefined, prevAutoAdvance: boolean, nextEmbed: string | null): boolean {
        return isSameEmbed(this, prev, prevAutoAdvance, nextEmbed);
    }

    public resetPlaybackState(): void {
        resetPlaybackState(this);
    }

    public resolveNativeSource(): void {
        resolveNativeSource(this);
    }

    protected override willUpdate(changed: ReadonlyMap<string, unknown>): void {
        willUpdate(this, changed);
    }

    protected override updated(changed: ReadonlyMap<string, unknown>): void {
        updated(this, changed);
    }

    public onIframeRef(iframe: HTMLIFrameElement | null): void {
        onIframeRef(this, iframe);
    }

    public onStageRef(stage: HTMLElement | null): void {
        onStageRef(this, stage);
    }

    pauseVideo(): void {
        pauseVideo(this);
    }

    public onVideoRef(video: HTMLVideoElement | null): void {
        onVideoRef(this, video);
    }

    public applyEmbedScale(): void {
        applyEmbedScale(this);
    }

    public sendCommands(commands: readonly EmbedCommand[]): void {
        sendCommands(this, commands);
    }

    public handleParsedMessage(parsed: any): boolean {
        return handleEmbedMessage(this, parsed);
    }

    public onEmbedMessage = (event: MessageEvent): void => {
        dispatchEmbedMessage(this, event);
    };

    public onIframeLoad(): void {
        onIframeLoad(this);
    }

    public onVideoEnded(): void {
        onVideoEnded(this);
    }

    public syncEmbedPlayback(): void {
        syncEmbedPlayback(this);
    }

    public onVideoError(): void {
        onVideoError(this);
    }

    public onRetry(): void {
        onRetry(this);
    }

    public onEmbedTap(event: Event): void {
        onEmbedTap(this, event);
    }

    public onSeekInput(event: Event): void {
        onSeekInput(this, event);
    }

    public onSeekCommit(event: Event): void {
        onSeekCommit(this, event);
    }

    public formatTime(seconds: number): string {
        return formatTime(seconds);
    }

    public onToggleSound(event: Event): void {
        onToggleSound(this, event);
    }

    public embedFrameClass(): string {
        return embedFrameClass(this);
    }

    protected override render(): void {
        renderMedia(this);
    }
}

customElements.define('vsc-media-video', ScrollMediaVideo);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-media-video': ScrollMediaVideo;
    }
}
