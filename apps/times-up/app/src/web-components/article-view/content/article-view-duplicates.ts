import { queryArticlesByLink } from '../../../db/db-query';
import type { Article } from '../../../packages/core/types';
import { dedupKey, isDedupLink, isUnmergedKey, unmergeNormLink } from '../../../services/feeds/article-dedup';
import { domainOf } from '../../../services/url';
import { el } from '../chrome/article-view-dom';

interface DuplicatesHost {
    articleId(): string | null;
    paint(): void;
    openMember(id: string): void;
}

/**
 * Same-story alternates for the open article (#246). Mirrors the topic-cluster
 * state: members carried on the grouped list row win; direct opens resolve by
 * normLink from the local library. Unmerged stories stay separate everywhere.
 */
export class ArticleDuplicatesState {
    members: Article[] = [];
    open = false;
    loading = false;
    private articleId: string | null = null;
    normLink: string | null = null;
    dedupKeyValue: string | null = null;
    private suppressed = false;
    private readonly host: DuplicatesHost;

    constructor(host: DuplicatesHost) {
        this.host = host;
    }

    reset(article: Article | null): void {
        this.articleId = article?.id ?? null;
        this.normLink = isDedupLink(article?.normLink) ? article.normLink : null;
        this.open = false;
        this.loading = false;
        const key = article ? dedupKey(article) : null;
        this.dedupKeyValue = key;
        this.suppressed =
            key !== null && (isUnmergedKey(key) || (this.normLink !== null && isUnmergedKey(this.normLink)));
        this.members = this.suppressed ? [] : (article?.duplicates ?? []);
        if (!this.suppressed && this.members.length === 0 && this.normLink) {
            void this.loadFromDb(article?.id ?? null);
        }
    }

    get visible(): boolean {
        return !this.suppressed && (this.members.length > 0 || this.loading);
    }

    openMember(id: string): void {
        this.host.openMember(id);
    }

    toggle(): void {
        this.open = !this.open;
        this.host.paint();
    }

    unmerge(): void {
        if (!this.dedupKeyValue && !this.normLink) return;
        // Store only the canonical dedup key (link:/title:) — the same form
        // the list's unmerge writes and its re-merge affordance removes.
        // (dedupArticles also honor a legacy raw normLink entry on read.)
        if (this.dedupKeyValue) unmergeNormLink(this.dedupKeyValue);
        this.suppressed = true;
        this.members = [];
        this.open = false;
        window.dispatchEvent(new CustomEvent('dedup-unmerge-changed'));
        this.host.paint();
    }

    private async loadFromDb(articleId: string | null): Promise<void> {
        if (!this.normLink || !articleId) return;
        this.loading = true;
        try {
            const rows = await queryArticlesByLink(this.normLink);
            if (this.articleId !== articleId || this.host.articleId() !== articleId) return;
            this.members = rows.filter((row) => row.id !== articleId);
        } catch {
            if (this.articleId === articleId) this.members = [];
        } finally {
            if (this.articleId === articleId && this.host.articleId() === articleId) {
                this.loading = false;
                this.host.paint();
            }
        }
    }
}

/** Other-sources section at the foot of the article view. */
export function buildDuplicatesLine(state: ArticleDuplicatesState): Node[] {
    if (!state.visible) return [];
    const section = el('section', 'same-story');
    section.setAttribute('aria-label', 'Other sources');
    const total = state.members.length + 1;
    const heading =
        state.loading && state.members.length === 0 ? 'Other sources' : `Other sources · Merged from ${total} sources`;
    const toggle = el('button', 'same-story-toggle', heading);
    toggle.setAttribute('aria-expanded', String(state.open));
    toggle.addEventListener('click', () => state.toggle());
    section.appendChild(toggle);
    if (state.loading) section.appendChild(el('p', 'same-story-status', 'Loading other sources…'));
    if (state.open && !state.loading) {
        if (state.members.length === 0) {
            section.appendChild(el('p', 'same-story-status', 'No other sources in your library.'));
        } else {
            const list = el('ul', 'same-story-members');
            for (const member of state.members) {
                const item = el('li');
                const open = el('button', 'same-story-member', member.title);
                open.addEventListener('click', () => state.openMember(member.id));
                item.appendChild(open);
                const domain = domainOf(member.link);
                if (domain) item.appendChild(el('span', 'same-story-domain', ` · ${domain}`));
                list.appendChild(item);
            }
            section.appendChild(list);
        }
    }
    if (state.open && (state.normLink || state.dedupKeyValue)) {
        const unmerge = el('button', 'same-story-unmerge', 'Unmerge these sources');
        unmerge.addEventListener('click', () => state.unmerge());
        section.appendChild(unmerge);
    }
    return [section];
}
