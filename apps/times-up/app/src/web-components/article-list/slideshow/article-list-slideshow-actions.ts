import {
    markArticleRead,
    markArticleUnread,
    noteOriginal,
    saveForLater,
    toggleStar,
    unsaveForLater,
} from '../../../packages/data/mutations';
import { groupIsStarred } from '../../../services/feeds/article-dedup';
import { fetchSavedArticlesList } from '../../../packages/data/query';
import { authEpoch } from '../../../services/auth';
import { safeHttpUrl } from '../../../services/feeds/parser';
import type { Article } from '../../../packages/core/types';
import { currentSlideshowArticle, type SlideshowHost } from './article-list-slideshow-state';

function patchItemById(items: Article[], id: string, patch: Partial<Article>): Article[] {
    return items.map((a) => {
        if (a.id === id) return { ...a, ...patch };
        const dups = a.duplicates;
        if (!dups) return a;
        const idx = dups.findIndex((d) => d.id === id);
        if (idx === -1) return a;
        const nextDups = dups.slice();
        nextDups[idx] = { ...nextDups[idx]!, ...patch };
        return { ...a, duplicates: nextDups };
    });
}

export async function toggleSlideshowStar(host: SlideshowHost): Promise<void> {
    const article = currentSlideshowArticle(host);
    if (!article) return;
    const row =
        host.items.find((a) => a.id === article.id || a.duplicates?.some((d) => d.id === article.id)) ?? article;
    const members = [row, ...(row.duplicates ?? [])];
    const anyStarred = groupIsStarred(row);
    const targets = anyStarred ? members.filter((m) => m.starred) : [article];
    const next = !anyStarred;
    for (const m of targets) host.items = patchItemById(host.items, m.id, { starred: next });
    const results = await Promise.all(targets.map((m) => toggleStar(m.id, next)));
    results.forEach((ok, i) => {
        if (!ok) host.items = patchItemById(host.items, targets[i]!.id, { starred: !next });
        else
            window.dispatchEvent(new CustomEvent('article-starred', { detail: { id: targets[i]!.id, starred: next } }));
    });
}

export async function toggleSlideshowRead(host: SlideshowHost): Promise<void> {
    const article = currentSlideshowArticle(host);
    if (!article) return;
    const nextRead: 0 | 1 = article.read ? 0 : 1;
    if (nextRead === 0) {
        host.slideshowMarked.delete(article.id);
        host.slideshowSuppressRead.add(article.id);
    } else {
        host.slideshowSuppressRead.delete(article.id);
    }
    host.items = host.items.map((a) => (a.id === article.id ? { ...a, read: nextRead } : a));
    const ok = nextRead === 1 ? await markArticleRead(article.id) : await markArticleUnread(article.id);
    if (!ok) {
        if (nextRead === 0) host.slideshowSuppressRead.delete(article.id);
        else host.slideshowMarked.delete(article.id);
        host.items = host.items.map((a) => (a.id === article.id ? { ...a, read: article.read } : a));
    } else {
        if (nextRead === 1) host.slideshowMarked.add(article.id);
        window.dispatchEvent(new CustomEvent('article-read', { detail: { id: article.id, read: nextRead } }));
    }
}

const savedRefreshSeq = new WeakMap<SlideshowHost, number>();

export async function refreshSavedArticles(host: SlideshowHost): Promise<void> {
    const seq = (savedRefreshSeq.get(host) ?? 0) + 1;
    savedRefreshSeq.set(host, seq);
    const epoch = authEpoch();
    try {
        const items = await fetchSavedArticlesList(epoch);
        if (!host.isConnected || epoch !== authEpoch() || savedRefreshSeq.get(host) !== seq) return;
        host.savedArticleIds = new Set(items.map((s) => s.articleId).filter((id): id is string => !!id));
        host.requestUpdate();
    } catch {
        // ignore
    }
}

export async function toggleSlideshowSave(host: SlideshowHost): Promise<void> {
    const article = currentSlideshowArticle(host);
    if (!article) return;
    const saved = host.savedArticleIds.has(article.id);
    const next = !saved;
    const ids = new Set(host.savedArticleIds);
    if (next) ids.add(article.id);
    else ids.delete(article.id);
    host.savedArticleIds = ids;
    const ok = next ? await saveForLater(article.id) : await unsaveForLater(article.id);
    if (!ok) {
        const revert = new Set(host.savedArticleIds);
        if (next) revert.delete(article.id);
        else revert.add(article.id);
        host.savedArticleIds = revert;
    }
    host.requestUpdate();
}

export function openSlideshowOriginal(article: Article | null): void {
    if (!article) return;
    noteOriginal(article.id, article.title);
    const link = safeHttpUrl(article.link);
    if (link) window.open(link, '_blank', 'noopener,noreferrer');
}
