// Minimal JSON HTTP core for Mastodon-API servers. Error messages name
// the instance and endpoint and never carry credentials or tokens.
export const HTTP_OK_STATUS = 200;

export type FetchImpl = typeof fetch;

export class MastodonApiError extends Error {
    readonly status: number | null;

    constructor(message: string, status: number | null = null) {
        super(message);
        this.name = 'MastodonApiError';
        this.status = status;
    }
}

const REQUEST_TIMEOUT_MS = 30_000;

interface ErrorBody {
    error?: string;
}

async function parseBody(response: Awaited<ReturnType<FetchImpl>>): Promise<unknown> {
    return (await response.json().catch(() => null)) as unknown;
}

function errorDetail(data: unknown): string {
    const detail = (data as ErrorBody | null)?.error;
    return detail ? `: ${detail}` : '';
}

async function send(instance: string, path: string, init: RequestInit, fetchImpl: FetchImpl): Promise<unknown> {
    let response: Awaited<ReturnType<FetchImpl>>;
    try {
        response = await fetchImpl(`https://${instance}${path}`, {
            ...init,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch {
        throw new MastodonApiError(`Could not reach ${instance} for ${path}`, null);
    }
    const data = await parseBody(response);
    if (!response.ok) {
        throw new MastodonApiError(
            `Instance ${instance} rejected request to ${path}${errorDetail(data)}`,
            response.status,
        );
    }
    return data;
}

/** GET JSON from a Mastodon-API server; `auth` is an OAuth access token. */
export async function mastodonGet(
    instance: string,
    path: string,
    params: Record<string, string | number | boolean | undefined>,
    fetchImpl: FetchImpl = fetch,
    auth?: string,
): Promise<unknown> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) query.set(key, String(value));
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (auth) headers['Authorization'] = `Bearer ${auth}`;
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return send(instance, `${path}${suffix}`, { method: 'GET', headers }, fetchImpl);
}

/** POST JSON to a Mastodon-API server; `auth` is an OAuth access token. */
export async function mastodonPost(
    instance: string,
    path: string,
    body: Record<string, unknown>,
    fetchImpl: FetchImpl = fetch,
    auth?: string,
): Promise<unknown> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth) headers['Authorization'] = `Bearer ${auth}`;
    return send(instance, path, { method: 'POST', headers, body: JSON.stringify(body) }, fetchImpl);
}

/**
 * POST form-encoded data. Mastodon's OAuth endpoints (/api/v1/apps,
 * /oauth/token, /oauth/revoke) reject JSON bodies — verified live:
 * mastodon.social answers 400 to JSON registration and 200 to form.
 */
export async function mastodonPostForm(
    instance: string,
    path: string,
    fields: Record<string, string>,
    fetchImpl: FetchImpl = fetch,
): Promise<unknown> {
    const body = new URLSearchParams(fields);
    const result = await send(
        instance,
        path,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() },
        fetchImpl,
    );
    return result;
}
