import type { FeedPreviewJson } from '../../services/api';
import { element } from './organize-view-dom';

const MAX_RECENT_ITEMS_SHOWN = 5;

/** Swap a folder with its neighbour. Out-of-range moves return the same order. */
export function movedFolderOrder(ids: readonly string[], index: number, delta: -1 | 1): string[] {
    const target = index + delta;
    if (index < 0 || index >= ids.length || target < 0 || target >= ids.length) return [...ids];
    const next = [...ids];
    next[index] = ids[target]!;
    next[target] = ids[index]!;
    return next;
}

export function renderFeedPreview(p: FeedPreviewJson): HTMLElement {
    const card = element('div', 'feed-preview-card');
    const meta = [`${p.itemCount} items`];
    if (p.lastPublishedAt) meta.push(`last published ${new Date(p.lastPublishedAt).toLocaleDateString()}`);
    if (p.averageIntervalHours != null) meta.push(`~${p.averageIntervalHours}h between items`);
    card.append(element('p', 'bundle-title', p.title), element('p', 'bundle-meta', meta.join(' · ')));
    if (p.siteUrl) card.append(element('p', 'bundle-desc', p.siteUrl));
    if (p.recentItems.length) {
        const list = element('ul', 'bundle-feeds');
        for (const item of p.recentItems.slice(0, MAX_RECENT_ITEMS_SHOWN)) {
            const li = element('li');
            li.textContent = item.title;
            list.append(li);
        }
        card.append(list);
    }
    return card;
}
