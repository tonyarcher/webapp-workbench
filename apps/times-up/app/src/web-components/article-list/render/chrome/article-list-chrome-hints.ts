import { DEFAULT_INTERESTING_STRICTNESS, topWords } from '../../../../services/interests/interesting-words';
import { interestingWordMapOf } from '../../interesting/article-list-interesting';
import type { MenuAnchor } from '../../../feed-menu/feed-menu';
import { el } from '../../interaction/article-list-dom';
import type { ArticleListRenderHost } from '../article-list-render';
import { actionButton } from './article-list-chrome-toolbar';

const TOP_WORDS_TO_SHOW = 3;

export function renderInterestingHint(host: ArticleListRenderHost): HTMLElement | null {
    if (!host.interestingActive()) return null;
    const strictness = host.interestingStrictness ?? DEFAULT_INTERESTING_STRICTNESS;
    const words = topWords(interestingWordMapOf(host.items), TOP_WORDS_TO_SHOW);
    const hint = !words.length
        ? 'Star articles to teach this filter.'
        : `✨ ${words.map((w) => `${w.word} · ${w.score}`).join(', ')} · showing ${host.items.length}`;
    const bar = el('div', 'interesting-bar');
    const label = el('label', 'interesting-selectivity');
    label.appendChild(el('span', undefined, 'Selectivity'));
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.step = '5';
    range.value = String(strictness);
    range.setAttribute('aria-label', 'Interesting selectivity');
    range.title = 'Higher hides more; lower shows more';
    range.addEventListener('change', host.onInterestingStrictness.bind(host));
    label.appendChild(range);
    bar.appendChild(label);
    const text = el('div', 'interesting-hint', hint);
    text.title = 'Top learned words';
    bar.appendChild(text);
    return bar;
}

export function renderAdvancedMenu(host: ArticleListRenderHost, existing?: Node): HTMLElement {
    const menu =
        existing instanceof HTMLElement && existing.localName === 'advanced-menu'
            ? existing
            : document.createElement('advanced-menu');
    (menu as unknown as { open: boolean }).open = host.advancedOpen;
    (menu as unknown as { anchor: MenuAnchor | null }).anchor = host.advancedAnchor;
    // Interesting uses client-side hideRead; server-side unreadOnly starves the batch.
    (menu as unknown as { unreadOnly: boolean }).unreadOnly = host.interestingActive()
        ? host.hideRead
        : host.unreadOnly;
    (menu as unknown as { hideUnread: boolean }).hideUnread = host.interestingActive();
    (menu as unknown as { markOnScroll: boolean }).markOnScroll = host.markOnScroll;
    (menu as unknown as { marking: boolean }).marking = host.marking;
    (menu as unknown as { pageSize: number }).pageSize = host.pageSize;
    (menu as unknown as { scopeLabel: string }).scopeLabel = host.scopeLabel();
    if (menu !== existing) {
        menu.addEventListener('unread-change', host.onAdvancedUnread.bind(host));
        menu.addEventListener('mark-scroll-change', host.onAdvancedMarkScroll.bind(host));
        menu.addEventListener('mark-before', host.onMarkBefore.bind(host));
        menu.addEventListener('apply-all', () => host.onApplyAllViews());
        menu.addEventListener('page-size-change', (e) => {
            host.pageSize = (e as CustomEvent<number>).detail;
            host.saveViewSettings();
        });
        menu.addEventListener('close', () => {
            host.advancedOpen = false;
        });
    }
    return menu;
}

/** Last page-load failure, rendered as a banner rather than an empty list. */
export function renderLoadError(host: ArticleListRenderHost): HTMLElement | null {
    if (!host.loadError) return null;
    const banner = el('div', 'load-error');
    banner.setAttribute('role', 'alert');
    banner.appendChild(document.createTextNode(host.loadError));
    banner.appendChild(document.createTextNode(' '));
    banner.appendChild(actionButton('btn', 'Retry', host.onRetryArticles.bind(host)));
    return banner;
}

/** Fill the stable scroll container. The element itself is created once by the component. */

export function renderSelectionBar(host: ArticleListRenderHost): HTMLElement | null {
    if (!host.selectedIds.length) return null;
    const bar = el('div', 'selection-bar');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Bulk actions');
    bar.appendChild(el('span', 'selection-count', `${host.selectedIds.length} selected`));
    bar.appendChild(actionButton('btn', 'Mark read', host.onBulkMarkRead.bind(host)));
    bar.appendChild(actionButton('btn', 'Star', host.onBulkStar.bind(host)));
    bar.appendChild(actionButton('btn', 'Not interesting', host.onBulkDerank.bind(host)));
    bar.appendChild(actionButton('btn', 'Clear', host.clearSelection.bind(host)));
    return bar;
}
