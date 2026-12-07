// Offline outbox (H1): mutations queue on failure, coalesce per target,
// flush in order on reconnect, drop permanent rejections visibly.
import 'fake-indexeddb/auto';
import { putFeed } from '../../src/db/db';
import { ingestFeed } from '../../src/services/syncing/sync';
import { flushOutbox, listOutbox } from '../../src/services/syncing/outbox';
import { assert, resetDb } from '../db/db-smoke-helpers';
import type { Feed } from '../../src/packages/core/types';

const OP_BATCH_SIZE = 3;
const ITEM_PUBLISH_SPACING_MS = 1000;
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
const priorWindow = (globalThis as Record<string, unknown>)['window'];
(globalThis as Record<string, unknown>)['window'] = { dispatchEvent: () => false };

const b64url = (value: string): string => Buffer.from(value, 'utf8').toString('base64url');
const exp = Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS;
const token = [b64url('{"alg":"RS256"}'), b64url(JSON.stringify({ sub: 'u1', exp })), 'sig'].join('.');
mem.set('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));

let mode: 'offline' | 'ok' | 'conflict' | 'server-error' | 'garbage' = 'offline';
const seenBodies: string[] = [];
const priorFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (mode === 'offline') throw new TypeError('Failed to fetch');
    seenBodies.push(`${init?.method ?? 'GET'} ${url} ${typeof init?.body === 'string' ? init.body : ''}`);
    if (mode === 'garbage') {
        return new Response('not json', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    if (mode === 'server-error') {
        return Response.json({ error: 'internal error' }, { status: 503 });
    }
    if (mode === 'conflict' && url.includes('/articles/state')) {
        return Response.json({ error: 'record changed' }, { status: 409 });
    }
    return Response.json({ ok: true, updated: 1 });
}) as typeof fetch;

try {
    await resetDb();
    const feed: Feed = {
        id: 'feed-outbox',
        title: 'Outbox Feed',
        url: 'https://outbox.example/rss',
        folderIds: [],
        unread: 0,
        addedAt: Date.now(),
    };
    await putFeed(feed);
    await ingestFeed(
        feed,
        {
            title: 'Outbox Feed',
            items: [0, 1, 2].map((i) => ({
                guid: `g${i}`,
                title: `Outbox story ${i}`,
                link: `https://outbox.example/${i}`,
                published: Date.now() - i * ITEM_PUBLISH_SPACING_MS,
            })),
        },
        feed,
        false,
    );

    const { markArticleRead, markArticleUnread, toggleStar } = await import('../../src/packages/data/mutations');
    const { saveBoardNote } = await import('../../src/packages/data/mutations-boards');
    assert((await markArticleRead('feed-outbox:g0')) === true, 'offline mark-read queues instead of reverting');
    let ops = await listOutbox();
    assert(ops.length === 1 && ops[0]?.kind === 'article-read' && ops[0]?.read === true, 'read op persisted in outbox');

    assert((await markArticleUnread('feed-outbox:g0')) === true, 'offline mark-unread queues');
    ops = await listOutbox();
    assert(ops.length === 1 && ops[0]?.read === false, 'same-target ops coalesce to the latest intent');

    assert((await toggleStar('feed-outbox:g1', true)) === true, 'offline star queues');
    assert((await saveBoardNote('board-1', 'feed-outbox:g1', 'offline note')) === true, 'offline board note queues');
    ops = await listOutbox();
    assert(ops.length === OP_BATCH_SIZE, 'three distinct ops are queued');

    mode = 'ok';
    seenBodies.length = 0;
    const flushed = await flushOutbox();
    assert(
        flushed.sent === OP_BATCH_SIZE && flushed.dropped.length === 0 && flushed.remaining === 0,
        'flush replays every queued op',
    );
    assert(
        seenBodies.some((b) => b.includes('"read":false')),
        'flush sends the coalesced read=false',
    );
    assert(
        seenBodies.some((b) => b.includes('"starred":true')),
        'flush sends the star',
    );
    assert(
        seenBodies.some((b) => b.includes('offline note')),
        'flush sends the board note',
    );
    assert((await listOutbox()).length === 0, 'outbox drains after a clean flush');

    mode = 'offline';
    assert((await toggleStar('feed-outbox:g2', true)) === true, 'star queues again for the conflict pass');
    mode = 'server-error';
    const keptOnServerError = await flushOutbox();
    assert(keptOnServerError.sent === 0 && keptOnServerError.dropped.length === 0, '5xx keeps the op queued');
    assert(keptOnServerError.remaining === 1, '5xx leaves the op for the next flush');
    mode = 'conflict';
    const conflicted = await flushOutbox();
    assert(conflicted.sent === 0 && conflicted.dropped.length === 1, 'permanent rejection drops the op visibly');
    assert(conflicted.dropped[0]?.reason.includes('record changed') ?? false, 'drop reason carries the server error');
    assert((await listOutbox()).length === 0, 'dropped op leaves the outbox');

    mode = 'offline';
    assert((await markArticleRead('feed-outbox:g2')) === true, 'read queues for the transient pass');
    const kept = await flushOutbox();
    assert(kept.sent === 0 && kept.remaining === 1, 'network failure keeps the op queued');
    mode = 'ok';
    const drained = await flushOutbox();
    assert(drained.sent === 1 && drained.remaining === 0, 'kept op drains on the next flush');
    mode = 'offline';
    assert((await toggleStar('feed-outbox:g2', true)) === true, 'star queues for the poison-op pass');
    mode = 'garbage';
    const poison1 = await flushOutbox();
    assert(poison1.dropped.length === 0 && poison1.remaining === 1, 'unknown error keeps the op for retry');
    const poison2 = await flushOutbox();
    assert(poison2.dropped.length === 0 && poison2.remaining === 1, 'unknown error keeps retrying up to the cap');
    const poison3 = await flushOutbox();
    assert(poison3.dropped.length === 1 && poison3.remaining === 0, 'poison op drops at the attempt cap and unblocks');
} finally {
    globalThis.fetch = priorFetch;
    if (priorWindow === undefined) delete (globalThis as Record<string, unknown>)['window'];
    else (globalThis as Record<string, unknown>)['window'] = priorWindow;
    if (priorStorage) Object.defineProperty(globalThis, 'localStorage', priorStorage);
    else delete (globalThis as Record<string, unknown>)['localStorage'];
    await resetDb();
}
