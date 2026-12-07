import { getDb } from '../../db/db';
import { AuthError, HttpStatusError } from '../api/api-client';
import { bustCounts, invalidateArticles, invalidateFrontPage, invalidateLibrary } from '../../packages/data/query';
import { toastApiError, toastError, toastInfo } from '../platform/toast';
import { articlesApi } from '../api';
import type { OutboxOp } from '../../packages/core/types';
import { boardsApi } from '../api/boards/api-boards';

/**
 * Offline action queue (H1). Mutations apply optimistically and, when the
 * server write fails, persist the intent here instead of reverting.
 * Flush replays absolute-state ops in queued order on reconnect/start:
 * last write wins per target (enqueue coalesces), transient failures
 * (network/auth) keep the queue, permanent rejections drop the op and are
 * surfaced to the reader instead of silently vanishing.
 */

export type OutboxOpInput = Omit<OutboxOp, 'id' | 'queuedAt'>;

export interface OutboxFlushSummary {
    sent: number;
    dropped: Array<{ op: OutboxOp; reason: string }>;
    remaining: number;
}

function targetKey(op: OutboxOpInput): string {
    return op.kind === 'board-note' ? `${op.kind}:${op.boardId}:${op.articleId}` : `${op.kind}:${op.articleId}`;
}

export async function enqueueOutbox(input: OutboxOpInput): Promise<void> {
    const db = await getDb();
    const op: OutboxOp = { ...input, id: crypto.randomUUID(), queuedAt: Date.now() };
    const tx = db.transaction('outbox', 'readwrite');
    const store = tx.objectStore('outbox');
    const existing = await store.getAll();
    for (const old of existing) {
        if (targetKey(old) === targetKey(op)) await store.delete(old.id);
    }
    await store.put(op);
    await tx.done;
}

export async function listOutbox(): Promise<OutboxOp[]> {
    const ops = await (await getDb()).getAll('outbox');
    return ops.sort((a, b) => a.queuedAt - b.queuedAt);
}

async function sendOp(op: OutboxOp): Promise<void> {
    if (op.kind === 'board-note') {
        await boardsApi.setEntryNote(op.boardId ?? '', op.articleId, op.note ?? '');
    } else if (op.kind === 'article-read') {
        await articlesApi.updateState([{ id: op.articleId, read: op.read === true }]);
    } else {
        await articlesApi.updateState([{ id: op.articleId, starred: op.starred === true }]);
    }
}

let flushing: Promise<OutboxFlushSummary> | null = null;

export function flushOutbox(): Promise<OutboxFlushSummary> {
    if (!flushing) {
        flushing = runFlush().finally(() => {
            flushing = null;
        });
    }
    return flushing;
}

async function runFlush(): Promise<OutboxFlushSummary> {
    const db = await getDb();
    const ops = await listOutbox();
    let sent = 0;
    const dropped: OutboxFlushSummary['dropped'] = [];
    for (const op of ops) {
        try {
            await sendOp(op);
            await db.delete('outbox', op.id);
            sent++;
        } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            if (isPermanentFailure(err)) {
                dropped.push({ op, reason });
                await db.delete('outbox', op.id);
                continue;
            }
            const attempts = (op.attempts ?? 0) + 1;
            const updated = { ...op, attempts };
            await db.put('outbox', updated);
            if (attempts >= MAX_FLUSH_ATTEMPTS) {
                dropped.push({ op: updated, reason: `${reason} (gave up after ${attempts} attempts)` });
                await db.delete('outbox', op.id);
                continue;
            }
            break;
        }
    }
    if (sent > 0 || dropped.length) {
        await invalidateArticles();
        await invalidateFrontPage();
        bustCounts();
        await invalidateLibrary();
        if (typeof window !== 'undefined' && ops.some((op) => op.kind === 'board-note')) {
            window.dispatchEvent(new CustomEvent('boards-changed'));
        }
    }
    return { sent, dropped, remaining: (await listOutbox()).length };
}

export async function flushOutboxWithNotice(): Promise<OutboxFlushSummary> {
    const summary = await flushOutbox().catch(() => ({ sent: 0, dropped: [], remaining: -1 }) as OutboxFlushSummary);
    if (summary.dropped.length) {
        const first = summary.dropped[0];
        toastError(
            `Could not sync ${summary.dropped.length} queued change(s) and dropped them${first ? `: ${first.reason}` : ''}.`,
        );
    } else if (summary.sent > 0) {
        toastInfo('Queued changes synced.');
    }
    return summary;
}

let started = false;

function onOnline(): void {
    void flushOutboxWithNotice();
}

export function startOutboxSync(): void {
    if (started || typeof window === 'undefined') return;
    started = true;
    window.addEventListener('online', onOnline);
    void flushOutboxWithNotice();
}

export function stopOutboxSync(): void {
    if (!started || typeof window === 'undefined') return;
    started = false;
    window.removeEventListener('online', onOnline);
}

/**
 * Queue ops after a failed write. Returns true when every op persisted
 * (the optimistic paint stays; flush will sync or surface a drop), false
 * when the queue itself is unavailable (callers revert as before).
 */
export async function queueOrReport(ops: OutboxOpInput[], err: unknown, failureMessage: string): Promise<boolean> {
    try {
        for (const op of ops) await enqueueOutbox(op);
    } catch {
        toastApiError(err, failureMessage);
        return false;
    }
    toastInfo('Offline — change queued; will sync on reconnect.');
    return true;
}

const HTTP_CLIENT_FIRST = 400;
const HTTP_CLIENT_LAST_EXCLUSIVE = 500;
const HTTP_REQUEST_TIMEOUT = 408;
const HTTP_TOO_MANY_REQUESTS = 429;
const MAX_FLUSH_ATTEMPTS = 3;

/**
 * Permanent means retrying the same op cannot succeed: a 4xx rejection
 * (except timeout/rate-limit, which are transient). Network failures,
 * aborts, auth loss, and 5xx all keep the op queued for the next flush.
 */
function isPermanentFailure(err: unknown): boolean {
    if (err instanceof AuthError || err instanceof TypeError) return false;
    if ((err as { name?: unknown }).name === 'AbortError') return false;
    if (!(err instanceof HttpStatusError)) return false;
    return (
        err.status >= HTTP_CLIENT_FIRST &&
        err.status < HTTP_CLIENT_LAST_EXCLUSIVE &&
        err.status !== HTTP_REQUEST_TIMEOUT &&
        err.status !== HTTP_TOO_MANY_REQUESTS
    );
}
