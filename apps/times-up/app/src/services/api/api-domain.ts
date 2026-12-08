import { API_VERSION, API_VERSION_HEADER, AuthError, apiFetch, apiUrl } from './api-client';
import { getAccessToken, refreshTokens } from '../auth';

const UNAUTHORIZED_STATUS = 401;

/**
 * Shared request verbs for one API domain. Subclasses name their endpoints,
 * so a domain module reads as the calls it makes rather than as fetch plumbing.
 */
export abstract class ApiDomain {
    protected get<T>(path: string): Promise<T> {
        return apiFetch(path) as Promise<T>;
    }

    protected post<T>(path: string, body?: unknown, init?: RequestInit): Promise<T> {
        return apiFetch(path, {
            ...init,
            method: 'POST',
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }) as Promise<T>;
    }

    /** Safe body-carrying query (HTTP QUERY): read-only calls with a request body, e.g. ask. */
    protected query<T>(path: string, body?: unknown): Promise<T> {
        return apiFetch(path, {
            method: 'QUERY',
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }) as Promise<T>;
    }

    protected put<T>(path: string, body?: unknown): Promise<T> {
        return apiFetch(path, {
            method: 'PUT',
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }) as Promise<T>;
    }

    protected del<T>(path: string, body?: unknown): Promise<T> {
        return apiFetch(path, {
            method: 'DELETE',
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }) as Promise<T>;
    }

    /** Plain-text response (OPML and similar), with the same auth retry as apiFetch. */
    protected async text(path: string, retried = false): Promise<string> {
        const token = await getAccessToken();
        if (!token) {
            window.dispatchEvent(new CustomEvent('times-up-auth-required'));
            throw new AuthError();
        }
        const res = await fetch(apiUrl(path), {
            headers: { Authorization: `Bearer ${token}`, [API_VERSION_HEADER]: API_VERSION },
        });
        if (res.status === UNAUTHORIZED_STATUS && !retried) {
            const next = await refreshTokens();
            if (next) return this.text(path, true);
            window.dispatchEvent(new CustomEvent('times-up-auth-required'));
            throw new AuthError();
        }
        if (!res.ok) {
            if (res.status === UNAUTHORIZED_STATUS) {
                window.dispatchEvent(new CustomEvent('times-up-auth-required'));
                throw new AuthError();
            }
            throw new Error(res.statusText);
        }
        return res.text();
    }
}
