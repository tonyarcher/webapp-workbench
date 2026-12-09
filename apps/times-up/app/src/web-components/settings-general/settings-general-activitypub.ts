import { type ActorResolveResult } from '../../services/api';
import { invalidateLibrary } from '../../packages/data/query';
import { sourcesApi } from '../../services/api';
import { parseApHandleInput } from '../../services/activitypub/handle';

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
