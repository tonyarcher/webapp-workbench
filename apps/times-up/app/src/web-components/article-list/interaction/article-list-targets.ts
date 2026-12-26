import { needScore } from '../../../services/discover/ranking';
import type { Article, ArticleSort, ListViewType } from '../../../packages/core/types';
export interface ResumeHost {
    items: Article[];
    cursor: number;
    listView: ListViewType;
    cols: number;
    resumeApplied: boolean;
    resumeArticleId: string | null;
    deepLinkArticleId: string | null;
    openArticle(article: Article): Promise<void>;
    scrollElRef?: { value: HTMLDivElement | null };
    updateComplete?: Promise<boolean>;
}

export function applyResumeAction(host: ResumeHost): void {
    if (host.resumeApplied) return;
    const targetId = host.deepLinkArticleId ?? host.resumeArticleId;
    if (targetId == null) return;
    const index = host.items.findIndex((article) => article.id === targetId);
    if (index < 0) return;
    host.resumeApplied = true;
    host.cursor = index;
    const target = host.listView === 'cards' ? Math.floor(index / Math.max(1, host.cols)) : index;
    // The browser scrolls the real row. applyResumeAction runs before the
    // newly loaded rows paint, so wait for updateComplete when available.
    const scrollToRow = (): void => {
        host.scrollElRef?.value
            ?.querySelector(`.viewport .row[data-index="${target}"]`)
            ?.scrollIntoView({ block: 'center' });
    };
    if (host.scrollElRef?.value?.querySelector(`.viewport .row[data-index="${target}"]`)) scrollToRow();
    else if (host.updateComplete) void host.updateComplete.then(scrollToRow);
    else queueMicrotask(scrollToRow);
    if (host.deepLinkArticleId) {
        const article = host.items[index];
        if (article) void host.openArticle(article);
    }
}

export function insertArticleForReveal(items: Article[], article: Article, sort: ArticleSort): Article[] {
    if (items.some((item) => item.id === article.id)) return items;
    const now = Date.now();
    const compare = (a: Article, b: Article): number =>
        sort === 'hot'
            ? b.hot - a.hot || a.id.localeCompare(b.id)
            : sort === 'oldest'
              ? a.published - b.published || a.id.localeCompare(b.id)
              : sort === 'need'
                ? needScore({
                      unread: b.read === 0,
                      affinity: b.affinity ?? 0,
                      clusterGrowth: b.clusterGrowth ?? 0,
                      worthy: b.scores?.worthy ?? 0,
                      interest: b.scores?.interest ?? 0,
                      publishedMs: b.published,
                      nowMs: now,
                  }) -
                      needScore({
                          unread: a.read === 0,
                          affinity: a.affinity ?? 0,
                          clusterGrowth: a.clusterGrowth ?? 0,
                          worthy: a.scores?.worthy ?? 0,
                          interest: a.scores?.interest ?? 0,
                          publishedMs: a.published,
                          nowMs: now,
                      }) ||
                  b.published - a.published ||
                  a.id.localeCompare(b.id)
                : b.published - a.published || a.id.localeCompare(b.id);
    return [...items, article].sort(compare);
}

interface TargetHost {
    resumeApplied: boolean;
    resumeArticleId: string | null;
    deepLinkArticleId: string | null;
    deepLinkArticle: Article | null;
}

export function prepareArticleTarget(host: TargetHost, changed: Map<string, unknown>): void {
    if (!changed.has('resumeArticleId') && !changed.has('deepLinkArticleId')) return;
    host.resumeApplied = false;
    const targetId = host.deepLinkArticleId ?? host.resumeArticleId;
    if (host.deepLinkArticle && host.deepLinkArticle.id !== targetId) host.deepLinkArticle = null;
}

interface RevealHost extends TargetHost {
    items: Article[];
    sort: ArticleSort;
    requestUpdate(): void;
}

export function revealArticleAction(host: RevealHost, article: Article): void {
    host.deepLinkArticle = article;
    host.items = insertArticleForReveal(host.items, article, host.sort);
    host.resumeApplied = false;
    host.requestUpdate();
}
