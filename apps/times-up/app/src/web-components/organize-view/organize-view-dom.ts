import type { FeedPreviewJson } from '../../services/api';
/** Small DOM builder shared by the Organize panels. */
export function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

const MAX_RECENT_ITEMS_SHOWN = 5;

/** Preview card for one feed's recent items. */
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
