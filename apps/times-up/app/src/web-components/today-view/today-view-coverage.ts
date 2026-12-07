import { coverageBalance } from '../../services/content/coverage-balance';
import { navigate } from '../../packages/core/router';
import type { Article, Feed } from '../../packages/core/types';
import { element } from './today-view-dom';

/** Local coverage meter for one Today section; empty when no topic is known. */
export function buildCoverageBar(articles: Article[], feeds: Feed[]): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const balance = coverageBalance(articles, feeds);
    if (!balance) return fragment;
    const bar = element('div', 'coverage-bar');
    bar.appendChild(
        element(
            'span',
            'coverage-label',
            `${balance.topic}: ${balance.outlets} outlet${balance.outlets === 1 ? '' : 's'} · ${balance.label}`,
        ),
    );
    for (const suggestion of balance.suggestions) {
        const button = element('button', 'coverage-suggestion', `Also: ${suggestion.title}`);
        button.addEventListener('click', () => navigate({ kind: 'feed', id: suggestion.feedId }));
        bar.appendChild(button);
    }
    fragment.appendChild(bar);
    return fragment;
}
