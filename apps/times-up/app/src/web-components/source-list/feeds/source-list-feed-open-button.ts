import type { Feed } from '../../../packages/core/types';
import { safeHttpUrl } from '../../../services/feeds/parser';
import { el, append } from '../render/source-list-dom';

/** Feed open button plus a sibling external-site link; no nested buttons. */
export function feedOpenControl(feed: Feed, onSelect: (feed: Feed) => void): HTMLElement {
    const wrap = el('div', 'feed-open-wrap');
    const button = el('button', 'feed-open');
    button.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect(feed);
    });
    const visitUrl = safeHttpUrl(feed.siteUrl) || safeHttpUrl(feed.url);
    const label = el('span', 'label', feed.title);
    label.title = visitUrl ? `${feed.title} — ${visitUrl}` : feed.title;
    append(button, el('span', 'dot'), label);
    if (feed.unread > 0) append(button, el('span', 'badge', feed.unread));
    wrap.appendChild(button);
    if (visitUrl) {
        const visit = document.createElement('a');
        visit.className = 'feed-visit';
        visit.href = visitUrl;
        visit.target = '_blank';
        visit.rel = 'noopener noreferrer';
        visit.textContent = '↗';
        visit.title = `Visit ${visitUrl}`;
        visit.setAttribute('aria-label', `Visit ${feed.title}`);
        visit.addEventListener('click', (e) => e.stopPropagation());
        wrap.appendChild(visit);
    }
    return wrap;
}
