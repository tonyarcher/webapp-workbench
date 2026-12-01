import {
    API_VERSION_HEADERS,
    fediverseConfigUrl,
    fediverseStartUrl,
    readErr,
    readFediverseConfig,
    readFediverseStart,
    safeAuthorizeUrl,
} from '../../services/api';

/**
 * The narrow host interface the fediverse helpers need. The shell passes
 * itself; the helpers never touch the DOM or the session beyond this.
 */
export interface FediverseHost {
    csrf: string;
    returnTo: string | null;
    busy: boolean;
    error: string;
    isConnected: boolean;
    render(): void;
    failNetwork(): void;
    postJson(url: string, payload: unknown, signal: AbortSignal): Promise<{ ok: boolean; body: unknown }>;
}

/** Whether the API offers fediverse sign-in. Fails closed: hidden on error. */
export async function loadFediverse(signal: AbortSignal): Promise<boolean> {
    try {
        const response = await fetch(fediverseConfigUrl(), {
            signal,
            credentials: 'include',
            headers: { ...API_VERSION_HEADERS },
        });
        if (!response.ok) return false;
        const body: unknown = await response.json();
        return readFediverseConfig(body);
    } catch {
        return false;
    }
}

/** Fixed messages for the API's fixed `fediverse_error` codes. The code itself is never rendered. */
export function fediverseErrorMessage(code: string): string {
    switch (code) {
        case 'host':
            return 'That instance name was not recognized. Check it and try again.';
        case 'state':
            return 'That sign-in request expired. Try again.';
        case 'remote':
            return 'Could not reach that instance. Try again later.';
        case 'denied':
            return 'The instance did not approve the sign-in.';
        case 'disabled':
            return 'Fediverse sign-in is not available right now.';
        default:
            return 'Fediverse sign-in failed. Try again.';
    }
}

/**
 * The landing state for a fediverse callback. The callback lands on the app
 * with fixed query keys: `fediverse_totp` set to `1` moves to the code prompt,
 * `fediverse_error=<code>` shows a fixed message. Null means a plain visit.
 */
export function fediverseLanding(search: string): { view: 'form'; error: string } | { view: 'totp' } | null {
    const params = new URLSearchParams(search);
    const err = params.get('fediverse_error');
    if (err !== null) return { view: 'form', error: fediverseErrorMessage(err) };
    if (params.get('fediverse_totp') === '1') return { view: 'totp' };
    return null;
}

/**
 * POST the instance host to `external/fediverse/start` and follow the returned
 * authorize URL. The API registers a per-login app at the instance; no token
 * ever reaches this helper.
 */
export async function submitFediverse(host: FediverseHost, instance: string, signal: AbortSignal): Promise<void> {
    host.busy = true;
    host.error = '';
    host.render();
    try {
        const result = await host.postJson(fediverseStartUrl(), { host: instance, return: host.returnTo }, signal);
        if (!host.isConnected) return;
        host.busy = false;
        if (!result.ok) {
            host.error = readErr(result.body);
            host.render();
            return;
        }
        const authorizeUrl = safeAuthorizeUrl(readFediverseStart(result.body));
        if (authorizeUrl === null) {
            host.error = 'could not start fediverse sign-in';
            host.render();
            return;
        }
        location.assign(authorizeUrl);
    } catch {
        host.failNetwork();
    }
    host.render();
}
