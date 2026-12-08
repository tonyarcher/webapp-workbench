import {
    markArticleRead,
    markArticleUnread,
    noteDerank,
    saveForLater,
    toggleStar,
    unsaveForLater,
} from '../../../../packages/data/mutations';
import { isSnapshotArticle } from '../../../../services/syncing/saved-queue';
import { fetchSavedArticlesList } from '../../../../packages/data/query';
import { stripTags } from '../../../../packages/util/text';
import { enqueue } from '../../../../services/content/listen-queue';
import { toastError, toastInfo } from '../../../../services/platform/toast';
import { navigate } from '../../../../packages/core/router';
import type { ArticleViewActionsHost } from './article-view-actions-host';

export async function onStar(host: ArticleViewActionsHost): Promise<void> {
    const started = host.article;
    if (!started || isSnapshotArticle(started)) return;
    const next = !started.starred;
    if (next) {
        host.prevDeranked = host.deranked;
        noteDerank(started.id, started.title, false);
        host.deranked = false;
    } else if (host.prevDeranked) {
        noteDerank(started.id, started.title, true);
        host.deranked = true;
        host.prevDeranked = false;
    }
    host.article = { ...started, starred: next };
    if (await toggleStar(started.id, next)) {
        window.dispatchEvent(new CustomEvent('article-starred', { detail: { id: started.id, starred: next } }));
    } else if (host.article?.id === started.id) {
        host.article = { ...host.article, starred: started.starred };
        window.dispatchEvent(
            new CustomEvent('article-starred', { detail: { id: started.id, starred: started.starred } }),
        );
    }
}

export async function onToggleRead(host: ArticleViewActionsHost): Promise<void> {
    const started = host.article;
    if (!started || isSnapshotArticle(started)) return;
    const nextRead: 0 | 1 = started.read ? 0 : 1;
    host.article = { ...started, read: nextRead };
    const ok = nextRead === 1 ? await markArticleRead(started.id) : await markArticleUnread(started.id);
    if (!ok) {
        if (host.article?.id === started.id) host.article = { ...host.article, read: started.read };
        window.dispatchEvent(new CustomEvent('article-read', { detail: { id: started.id, read: started.read } }));
        return;
    }
    window.dispatchEvent(new CustomEvent('article-read', { detail: { id: started.id, read: nextRead } }));
}

export async function refreshSavedState(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a) {
        host.savedForLater = false;
        host.paint();
        return;
    }
    const gen = ++host.savedStateGen;
    try {
        const items = await fetchSavedArticlesList();
        if (host.article?.id !== a.id || host.savedStateGen !== gen) return;
        host.savedForLater = items.some((s) => s.articleId === a.id);
        host.paint();
    } catch {
        // keep previous state on transient failures
    }
}

export function enqueueListen(host: ArticleViewActionsHost): void {
    const a = host.article;
    if (!a) return;
    const text = stripTags(a.content ?? a.summary ?? '');
    try {
        enqueue({ id: a.id, title: a.title, text });
        window.dispatchEvent(new CustomEvent('listen-queue-changed'));
        toastInfo('Added to listen queue');
        navigate({ kind: 'listen' });
    } catch {
        toastError('Could not add to listen queue (storage full).');
    }
}

export async function onToggleSaved(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a || isSnapshotArticle(a)) return;
    const next = !host.savedForLater;
    // Invalidate any in-flight refresh so it cannot overwrite optimistic intent.
    host.savedStateGen++;
    host.savedForLater = next;
    host.paint();
    const ok = next ? await saveForLater(a.id) : await unsaveForLater(a.id);
    if (!ok) {
        if (host.article?.id === a.id) {
            host.savedForLater = !next;
            host.paint();
        }
        void host.refreshSavedState();
        return;
    }
    void host.refreshSavedState();
}

export function onDerank(host: ArticleViewActionsHost): void {
    const a = host.article;
    if (!a || isSnapshotArticle(a)) return;
    const next = !host.deranked;
    if (next) {
        host.prevStarred = a.starred;
        noteDerank(a.id, a.title, true);
        host.deranked = true;
        if (a.starred) {
            host.article = { ...a, starred: false };
            void toggleStar(a.id, false);
        }
    } else {
        noteDerank(a.id, a.title, false);
        host.deranked = false;
        if (host.prevStarred) {
            host.article = { ...a, starred: true };
            void toggleStar(a.id, true);
            host.prevStarred = false;
        }
    }
    host.paint();
}
