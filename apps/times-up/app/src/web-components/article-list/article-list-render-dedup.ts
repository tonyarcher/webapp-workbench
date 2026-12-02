import { coverageCount } from '../../services/article-dedup';
import type { Article } from '../../types';
import { el } from './article-list-dom';

export function coverageBadge(article: Article): HTMLElement | null {
    const count = coverageCount(article);
    if (count < 2) return null;
    const badge = el('span', 'coverage-badge', `Covered by ${count} feeds`);
    badge.title = `This story appears in ${count} feeds`;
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
