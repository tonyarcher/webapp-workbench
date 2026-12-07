import {
    coverageCount,
    dedupKey,
    isUnmergedKey,
    remergeNormLink,
    unmergeNormLink,
} from '../../../services/feeds/article-dedup';
import type { Article } from '../../../packages/core/types';
import { el } from '../interaction/article-list-dom';

export function coverageBadge(article: Article): HTMLElement | null {
    const count = coverageCount(article);
    if (count < 2) {
        const key = dedupKey(article);
        if (!key || !isUnmergedKey(key)) return null;
        const btn = el('button', 'coverage-badge coverage-badge-unmerged', 'Unmerged');
        btn.type = 'button';
        btn.title = 'This story was unmerged. Click to re-merge duplicates.';
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            remergeNormLink(key);
            btn.dispatchEvent(new CustomEvent('dedup-unmerge-changed', { bubbles: true, composed: true }));
        });
        return btn;
    }
    const badge = el('span', 'coverage-badge', `Merged from ${count} sources`);
    badge.title = `This story is merged from ${count} sources`;
    return badge;
}

export function duplicateMembers(article: Article, feedTitle: (id: string) => string | undefined): HTMLElement | null {
    const dups = article.duplicates;
    if (!dups || dups.length === 0) return null;
    const details = document.createElement('details');
    details.className = 'dup-members';
    const summary = document.createElement('summary');
    summary.textContent = `${dups.length} other source${dups.length === 1 ? '' : 's'}`;
    details.appendChild(summary);
    const key = dedupKey(article);
    if (key) {
        const actions = el('div', 'dup-actions');
        const btn = el('button', 'btn', 'Unmerge');
        btn.type = 'button';
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            unmergeNormLink(key);
            btn.dispatchEvent(new CustomEvent('dedup-unmerge-changed', { bubbles: true, composed: true }));
        });
        actions.appendChild(btn);
        details.appendChild(actions);
    }
    const list = document.createElement('ul');
    list.className = 'dup-list';
    for (const dup of dups) {
        const li = document.createElement('li');
        li.className = 'dup-item';
        const btn = el('button', 'dup-open title-open', dup.title);
        btn.type = 'button';
        btn.addEventListener('click', (e: MouseEvent) => {
            e.stopPropagation();
            btn.dispatchEvent(
                new CustomEvent('open-article-member', { bubbles: true, composed: true, detail: { article: dup } }),
            );
        });
        const left = el('span', 'dup-left');
        if (dup.read === 0) left.appendChild(el('span', 'unread-dot'));
        left.appendChild(btn);
        li.appendChild(left);
        li.appendChild(el('span', 'dup-meta', feedTitle(dup.feedId) ?? 'Feed'));
        list.appendChild(li);
    }
    details.appendChild(list);
    return details;
}
