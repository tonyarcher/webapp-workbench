// Article notes sync (H4): save, stale-base conflict, and missing-note reads
// against a stubbed server with last-write-wins plus conflict surfacing.
import { fetchArticleNote, saveArticleNote, NoteConflictError } from '../../src/services/syncing/notes-sync';
import { assert } from '../smoke-assert';

const INITIAL_NOTE_VERSION = 2000;
const STALE_BASE_VERSION = 3000;
const TOKEN_TTL_SECONDS = 3600;
const MS_PER_SECOND = 1000;

const mem = new Map<string, string>();
const priorStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
    value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    },
    configurable: true,
});

const b64url = (value: string): string => Buffer.from(value, 'utf8').toString('base64url');
const exp = Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS;
const token = [b64url('{"alg":"RS256"}'), b64url(JSON.stringify({ sub: 'u1', exp })), 'sig'].join('.');
mem.set('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));

const server = new Map<string, { body: string; updatedAt: number }>();
const priorFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const match = /\/notes\/([^/?]+)/.exec(url);
    if (!match) return new Response('{}', { status: 404 });
    const articleId = decodeURIComponent(match[1] ?? '');
    if (method === 'GET') {
        const found = server.get(articleId);
        return Response.json(
            found ? { articleId, body: found.body, updatedAt: found.updatedAt } : { articleId, body: '', updatedAt: 0 },
        );
    }
    if (method === 'PUT') {
        const payload = JSON.parse(String(init?.body ?? '{}')) as { body?: string; baseUpdatedAt?: number };
        const current = server.get(articleId);
        const currentUpdatedAt = current?.updatedAt ?? 0;
        if (payload.baseUpdatedAt != null && payload.baseUpdatedAt !== currentUpdatedAt) {
            return Response.json({ error: 'note changed on another device' }, { status: 409 });
        }
        const body = payload.body ?? '';
        if (!body.trim()) server.delete(articleId);
        else server.set(articleId, { body, updatedAt: 2000 });
        return Response.json({ articleId, body, updatedAt: body.trim() ? INITIAL_NOTE_VERSION : 0 });
    }
    return new Response('{}', { status: 405 });
}) as typeof fetch;

try {
    const missing = await fetchArticleNote('a1');
    assert(missing.body === '' && missing.updatedAt === 0, 'missing note reads as empty');

    const saved = await saveArticleNote('a1', 'first draft', 0);
    assert(
        saved.body === 'first draft' && saved.updatedAt === INITIAL_NOTE_VERSION,
        'first save stamps server version',
    );

    server.set('a1', { body: 'changed elsewhere', updatedAt: 3000 });
    let conflict: NoteConflictError | null = null;
    try {
        await saveArticleNote('a1', 'my edit', INITIAL_NOTE_VERSION);
    } catch (err) {
        if (err instanceof NoteConflictError) conflict = err;
    }
    assert(conflict !== null, 'stale base surfaces a conflict');
    assert(conflict?.server.body === 'changed elsewhere', 'conflict carries the server text');

    const forced = await saveArticleNote('a1', 'my edit', STALE_BASE_VERSION);
    assert(
        forced.body === 'my edit' && forced.updatedAt === INITIAL_NOTE_VERSION,
        'keep-mine save with fresh base succeeds',
    );

    const cleared = await saveArticleNote('a1', '', INITIAL_NOTE_VERSION);
    assert(cleared.body === '' && cleared.updatedAt === 0, 'blank save clears the note');
} finally {
    globalThis.fetch = priorFetch;
    if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
    else delete (globalThis as Record<string, unknown>)['localStorage'];
}
