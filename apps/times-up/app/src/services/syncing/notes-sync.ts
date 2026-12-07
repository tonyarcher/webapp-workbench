// Per-article user notes sync (H4). Server is source of truth, last write
// wins per article; a save based on a stale updatedAt answers conflict and
// the caller surfaces the server text instead of overwriting silently.

import { apiFetch } from '../api/api-client';

export interface UserNote {
    articleId: string;
    body: string;
    updatedAt: number;
}

export class NoteConflictError extends Error {
    readonly server: UserNote;

    constructor(server: UserNote) {
        super('note changed on another device');
        this.name = 'NoteConflictError';
        this.server = server;
    }
}

function asNote(value: unknown, articleId: string): UserNote {
    const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    return {
        articleId: typeof raw['articleId'] === 'string' ? raw['articleId'] : articleId,
        body: typeof raw['body'] === 'string' ? raw['body'] : '',
        updatedAt: typeof raw['updatedAt'] === 'number' ? raw['updatedAt'] : 0,
    };
}

export async function fetchArticleNote(articleId: string): Promise<UserNote> {
    const data = await apiFetch(`/notes/${encodeURIComponent(articleId)}`);
    return asNote(data, articleId);
}

async function putNote(articleId: string, body: string, baseUpdatedAt: number): Promise<UserNote> {
    const data = await apiFetch(`/notes/${encodeURIComponent(articleId)}`, {
        method: 'PUT',
        body: JSON.stringify({ body, baseUpdatedAt }),
    });
    return asNote(data, articleId);
}

/**
 * Save with optimistic concurrency: when the server copy moved past
 * baseUpdatedAt, throw NoteConflictError carrying the server note so the
 * reader can choose instead of having either copy silently clobbered.
 */
export async function saveArticleNote(articleId: string, body: string, baseUpdatedAt: number): Promise<UserNote> {
    try {
        return await putNote(articleId, body, baseUpdatedAt);
    } catch (err) {
        let server: UserNote;
        try {
            server = await fetchArticleNote(articleId);
        } catch {
            throw err;
        }
        if (server.updatedAt !== baseUpdatedAt && server.body !== body) {
            throw new NoteConflictError(server);
        }
        throw err;
    }
}
