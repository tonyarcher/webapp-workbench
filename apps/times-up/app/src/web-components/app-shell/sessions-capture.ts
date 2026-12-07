import { parseArticleId, parsePath } from '../../packages/core/router';
import { apiFetch } from '../../services/api/api-client';
import { saveSession, touchSession, type ResearchSession } from '../../services/storage/sessions';
import { toastInfo } from '../../services/platform/toast';
import type { View } from '../../packages/core/types';

const MAX_SEARCH_QUERY_CHARS = 40;
const CAPTURE_POLL_DELAY_MS = 100;

function* walkElements(root: ParentNode): Generator<HTMLElement> {
    const stack: ParentNode[] = [root];
    while (stack.length) {
        const current = stack.pop();
        if (!current?.querySelectorAll) continue;
        for (const node of current.querySelectorAll('*')) {
            yield node as HTMLElement;
            if ((node as HTMLElement).shadowRoot) stack.push((node as HTMLElement).shadowRoot as ParentNode);
        }
    }
}

/** The list/board scroll container resume should restore, when rendered. */
export function findScrollContainer(): HTMLElement | null {
    for (const node of walkElements(document)) {
        const tag = node.tagName.toLowerCase();
        if (tag !== 'article-list' && tag !== 'board-view') continue;
        const selector = tag === 'article-list' ? '.scroll' : '.body';
        const found = node.shadowRoot?.querySelector(selector);
        if (found instanceof HTMLElement) return found;
    }
    return document.scrollingElement instanceof HTMLElement ? document.scrollingElement : null;
}

function apiScopeFor(view: View): string {
    if (view.kind === 'folder') return `folder:${view.id}`;
    if (view.kind === 'feed') return `feed:${view.id}`;
    if (view.kind === 'search' && view.id) {
        if (view.scope === 'folder') return `folder:${view.id}`;
        if (view.scope === 'feed') return `feed:${view.id}`;
    }
    return 'all';
}

function defaultSessionName(view: View): string {
    if (view.kind === 'search' && view.q) return view.q.slice(0, MAX_SEARCH_QUERY_CHARS);
    if (view.kind === 'board') return 'Board investigation';
    return 'Research session';
}

/** Snapshot the current desk state: route, open case/article, list scroll. */
export function captureCurrentSession(name: string, now = Date.now()): ResearchSession {
    const raw = window.location.hash.replace(/^#\/?/, '');
    const [pathPart = '', ...queryParts] = raw.split('?');
    const search = queryParts.join('?');
    const view = parsePath(pathPart, search);
    const boardId = view.kind === 'board' ? view.id : null;
    return {
        id: crypto.randomUUID(),
        name,
        route: raw,
        viewKind: view.kind,
        scope: apiScopeFor(view),
        boardId,
        articleId: parseArticleId(search),
        scrollTop: findScrollContainer()?.scrollTop ?? window.scrollY,
        savedAt: now,
        lastTouchedAt: now,
    };
}

export function saveCurrentSessionWithPrompt(): void {
    const raw = window.location.hash.replace(/^#\/?/, '');
    const [pathPart = '', ...queryParts] = raw.split('?');
    const view = parsePath(pathPart, queryParts.join('?'));
    const name = window.prompt('Session name', defaultSessionName(view))?.trim();
    if (!name) return;
    saveSession(captureCurrentSession(name));
    toastInfo(`Session saved: ${name}`);
}

/**
 * Re-apply the captured scroll position once the target view has rendered.
 * Stops as soon as a tick finds the container already at the target, so
 * later user scrolling is never fought; re-applies only while renders keep
 * resetting it.
 */
export async function restoreScrollWhenReady(
    scrollTop: number,
    attempts = 30,
    findContainer: () => HTMLElement | null = findScrollContainer,
): Promise<void> {
    let applied = false;
    for (let i = 0; i < attempts; i++) {
        const container = findContainer();
        if (container && container.scrollHeight > 0) {
            if (applied && Math.abs(container.scrollTop - scrollTop) <= 2) return;
            container.scrollTop = scrollTop;
            applied = true;
        }
        await new Promise((done) => setTimeout(done, CAPTURE_POLL_DELAY_MS));
    }
}

export function resumeSession(session: ResearchSession): void {
    touchSession(session.id);
    window.location.hash = `#/${session.route}`;
    void restoreScrollWhenReady(session.scrollTop);
}

/** Rows arrived since the session was saved, capped at the API page limit. */
export async function fetchNewRowCount(session: ResearchSession): Promise<number | null> {
    try {
        const data = (await apiFetch(
            `/articles?scope=${encodeURIComponent(session.scope)}&since=${session.savedAt}&limit=10000`,
        )) as { items?: unknown };
        return Array.isArray(data.items) ? data.items.length : null;
    } catch {
        return null;
    }
}
