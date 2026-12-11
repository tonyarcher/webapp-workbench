import { API_VERSION_HEADERS, isCsrfError } from '../../services/api';

const HTTP_FORBIDDEN = 403;

/**
 * The narrow host interface the mutate helpers need. The shell passes itself;
 * the helpers own the CSRF retry dance, never the session state beyond it.
 */
export interface MutateHost {
    csrf: string;
    isConnected: boolean;
    loadCsrf(signal: AbortSignal): Promise<string | null>;
}

/**
 * Mutating call with the CSRF pair, retrying once after a fresh token.
 *
 * `wb_csrf` expires after 12h, but a tab left open keeps the token it read
 * at boot. The next POST then sends a header with no cookie and the API
 * answers 403 before any handler runs. Re-fetching /csrf re-issues the
 * cookie, so the retry matches; the rejected request changed nothing, which
 * is what makes the retry safe. `payload` is undefined for a bodyless call.
 */
export async function mutateJson(
    host: MutateHost,
    method: string,
    url: string,
    payload: unknown,
    signal: AbortSignal,
): Promise<{ ok: boolean; body: unknown }> {
    const first = await mutateOnce(host, method, url, payload, signal);
    const firstBody: unknown = await first.json().catch(() => null);
    if (first.status !== HTTP_FORBIDDEN || !isCsrfError(firstBody)) return { ok: first.ok, body: firstBody };
    const token = await host.loadCsrf(signal);
    if (!token || !host.isConnected) return { ok: first.ok, body: firstBody };
    host.csrf = token;
    const retry = await mutateOnce(host, method, url, payload, signal);
    return { ok: retry.ok, body: await retry.json().catch(() => null) };
}

function mutateOnce(
    host: MutateHost,
    method: string,
    url: string,
    payload: unknown,
    signal: AbortSignal,
): Promise<Response> {
    const headers: Record<string, string> = { ...API_VERSION_HEADERS, 'X-CSRF-Token': host.csrf };
    const init: RequestInit = { method, signal, credentials: 'include', headers };
    if (payload !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(payload);
    }
    return fetch(url, init);
}
