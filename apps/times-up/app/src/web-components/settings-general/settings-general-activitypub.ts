import { type ActorResolveResult, type AtprotocolResolveResult } from '../../services/api';
import { invalidateLibrary } from '../../packages/data/query';
import { sourcesApi } from '../../services/api';
import { parseApHandleInput } from '../../services/activitypub/handle';
import { parseAtprotocolInput } from '../../services/atprotocol/handle';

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
