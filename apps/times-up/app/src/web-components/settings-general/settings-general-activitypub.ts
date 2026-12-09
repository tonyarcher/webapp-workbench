import {
    type ActorResolveResult,
    type AtprotocolResolveResult,
    type RedditResolveResult,
    type YoutubeResolveResult,
} from '../../services/api';
import { invalidateLibrary } from '../../packages/data/query';
import { sourcesApi } from '../../services/api';
import { parseApHandleInput } from '../../services/activitypub/handle';
import { parseAtprotocolInput } from '../../services/atprotocol/handle';
import { parseYoutubeInput } from '../../services/youtube/handle';
import { parseRedditInput } from '../../services/reddit/handle';

/** State and setters the ActivityPub handlers need from the settings panel. */
export interface ActivityPubHost {
    apBusy: boolean;
    apStatus: string;
    apStatusError: boolean;
    apActor: ActorResolveResult | null;
    status: string;
    statusError: boolean;
    shadowRoot: ShadowRoot | null;
    cancelDiscover: () => void;
}

function handleInput(host: ActivityPubHost): string {
    return host.shadowRoot?.querySelector<HTMLInputElement>('input[data-ap-handle]')?.value.trim() ?? '';
}

function fail(host: ActivityPubHost, message: string): void {
    host.apStatus = message;
    host.apStatusError = true;
}

/** Resolve a Mastodon/ActivityPub handle to its actor preview. */
export async function resolveActivityPub(host: ActivityPubHost): Promise<void> {
    const handle = handleInput(host);
    if (!parseApHandleInput(handle)) {
        fail(host, 'Enter a handle like @user@instance.');
        return;
    }
    host.apBusy = true;
    try {
        const actor = await sourcesApi.resolveActivityPub(handle);
        host.apActor = actor;
        host.apStatus = `${actor.name} (${actor.handle})`;
        host.apStatusError = false;
    } catch (err) {
        host.apActor = null;
        fail(host, err instanceof Error ? err.message : 'Could not resolve that account');
    } finally {
        host.apBusy = false;
    }
}

/** Follow the resolved actor as a source and close the finder. */
export async function followActivityPub(host: ActivityPubHost): Promise<void> {
    const actor = host.apActor;
    if (!actor) return;
    host.apBusy = true;
    try {
        await sourcesApi.followActivityPub(actor.handle);
        await invalidateLibrary();
        host.status = `Following ${actor.name}.`;
        host.statusError = false;
        host.cancelDiscover();
    } catch (err) {
        fail(host, err instanceof Error ? err.message : 'Could not follow that account');
    } finally {
        host.apBusy = false;
    }
}

/** State and setters the AT Protocol handlers need from the settings panel. */
export interface AtprotocolHost {
    atpBusy: boolean;
    atpStatus: string;
    atpStatusError: boolean;
    atpActor: AtprotocolResolveResult | null;
    status: string;
    statusError: boolean;
    shadowRoot: ShadowRoot | null;
    cancelDiscover: () => void;
}

function atpHandleInput(host: AtprotocolHost): string {
    return host.shadowRoot?.querySelector<HTMLInputElement>('input[data-atp-handle]')?.value.trim() ?? '';
}

function atpFail(host: AtprotocolHost, message: string): void {
    host.atpStatus = message;
    host.atpStatusError = true;
}

/** Resolve a Bluesky/AT Protocol handle or DID to its actor preview. */
export async function resolveAtprotocol(host: AtprotocolHost): Promise<void> {
    const input = atpHandleInput(host);
    const parsed = parseAtprotocolInput(input);
    if (!parsed) {
        atpFail(host, 'Enter a Bluesky handle like @alice.bsky.social.');
        return;
    }
    host.atpBusy = true;
    try {
        const actor = await sourcesApi.resolveAtprotocol(parsed);
        host.atpActor = actor;
        host.atpStatus = `${actor.name} (@${actor.handle})`;
        host.atpStatusError = false;
    } catch (err) {
        host.atpActor = null;
        atpFail(host, err instanceof Error ? err.message : 'Could not resolve that account');
    } finally {
        host.atpBusy = false;
    }
}

/** Follow the resolved AT Protocol actor as a source and close the finder. */
export async function followAtprotocol(host: AtprotocolHost): Promise<void> {
    const actor = host.atpActor;
    if (!actor) return;
    host.atpBusy = true;
    try {
        await sourcesApi.followAtprotocol(actor.handle);
        await invalidateLibrary();
        host.status = `Following ${actor.name}.`;
        host.statusError = false;
        host.cancelDiscover();
    } catch (err) {
        atpFail(host, err instanceof Error ? err.message : 'Could not follow that account');
    } finally {
        host.atpBusy = false;
    }
}

/** State and setters the YouTube handlers need from the settings panel. */
export interface YoutubeHost {
    ytBusy: boolean;
    ytStatus: string;
    ytStatusError: boolean;
    ytSource: YoutubeResolveResult | null;
    status: string;
    statusError: boolean;
    shadowRoot: ShadowRoot | null;
    cancelDiscover: () => void;
}

function ytFail(host: YoutubeHost, message: string): void {
    host.ytStatus = message;
    host.ytStatusError = true;
}

/** Resolve a YouTube handle, channel ID, or playlist to its source preview. */
export async function resolveYoutube(host: YoutubeHost): Promise<void> {
    const input = host.shadowRoot?.querySelector<HTMLInputElement>('input[data-yt-handle]')?.value.trim() ?? '';
    const parsed = parseYoutubeInput(input);
    if (!parsed) {
        ytFail(host, 'Enter a YouTube handle, channel ID, or playlist URL.');
        return;
    }
    host.ytBusy = true;
    try {
        const source = await sourcesApi.resolveYoutube(parsed);
        host.ytSource = source;
        host.ytStatus = source.handle ? `${source.title} (@${source.handle})` : source.title;
        host.ytStatusError = false;
    } catch (err) {
        host.ytSource = null;
        ytFail(host, err instanceof Error ? err.message : 'Could not resolve that channel');
    } finally {
        host.ytBusy = false;
    }
}

/** Follow the resolved YouTube source and close the finder. */
export async function followYoutube(host: YoutubeHost): Promise<void> {
    const source = host.ytSource;
    if (!source) return;
    host.ytBusy = true;
    try {
        await sourcesApi.followYoutube(
            source.handle ? `@${source.handle}` : (source.channelId ?? source.playlistId ?? ''),
        );
        await invalidateLibrary();
        host.status = `Following ${source.title}.`;
        host.statusError = false;
        host.cancelDiscover();
    } catch (err) {
        ytFail(host, err instanceof Error ? err.message : 'Could not follow that channel');
    } finally {
        host.ytBusy = false;
    }
}

/** State and setters the Reddit handlers need from the settings panel. */
export interface RedditHost {
    rdBusy: boolean;
    rdStatus: string;
    rdStatusError: boolean;
    rdSource: RedditResolveResult | null;
    status: string;
    statusError: boolean;
    shadowRoot: ShadowRoot | null;
    cancelDiscover: () => void;
}

function rdFail(host: RedditHost, message: string): void {
    host.rdStatus = message;
    host.rdStatusError = true;
}

/** Resolve a subreddit or user to its source preview. */
export async function resolveReddit(host: RedditHost): Promise<void> {
    const input = host.shadowRoot?.querySelector<HTMLInputElement>('input[data-rd-handle]')?.value.trim() ?? '';
    const parsed = parseRedditInput(input);
    if (!parsed) {
        rdFail(host, 'Enter a subreddit like r/programming.');
        return;
    }
    host.rdBusy = true;
    try {
        const source = await sourcesApi.resolveReddit(parsed);
        host.rdSource = source;
        host.rdStatus = `${source.title}`;
        host.rdStatusError = false;
    } catch (err) {
        host.rdSource = null;
        rdFail(host, err instanceof Error ? err.message : 'Could not resolve that source');
    } finally {
        host.rdBusy = false;
    }
}

/** Follow the resolved Reddit source and close the finder. */
export async function followReddit(host: RedditHost): Promise<void> {
    const source = host.rdSource;
    if (!source) return;
    host.rdBusy = true;
    try {
        const input = source.kind === 'user' ? `u/${source.name}` : `r/${source.name}`;
        await sourcesApi.followReddit(input);
        await invalidateLibrary();
        host.status = `Following ${source.title}.`;
        host.statusError = false;
        host.cancelDiscover();
    } catch (err) {
        rdFail(host, err instanceof Error ? err.message : 'Could not follow that source');
    } finally {
        host.rdBusy = false;
    }
}
