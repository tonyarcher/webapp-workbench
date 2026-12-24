import type { ArticleSort, ListViewType } from '../../../../packages/core/types';
import { el } from '../../interaction/article-list-dom';
import type { ArticleListRenderHost } from '../article-list-render';
import { togglePriorityOnly } from '../../interaction/article-list-host-handlers';
import { attachScrollArrows } from '../../../scroll-arrows';
import { PAGE_SIZES } from '../../view/article-list-settings';

/** Search box and field scope. Body text is no longer stored locally, so the
 *  server searches title, summary, author, domain, link and the excerpt head;
 *  "Headlines" narrows that to title only. */
function renderSearchBox(host: ArticleListRenderHost): HTMLElement {
    const box = el('div', 'search-box');
    const input = el('input', 'search-input');
    input.type = 'search';
    input.placeholder = 'Search articles';
    input.setAttribute('aria-label', 'Search articles');
    input.value = host.view.kind === 'search' ? (host.view.q ?? '') : '';
    const commit = (): void => host.onSearchQuery(input.value);
    input.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter') commit();
    });
    input.addEventListener('change', commit);
    box.appendChild(input);
    const scope = labeledSelect(
        'search-scope',
        'Search fields',
        host.searchScope,
        [
            ['all', 'Headlines + text'],
            ['title', 'Headlines only'],
        ] as Array<[string, string]>,
        (e) => host.onSearchScope((e.target as HTMLSelectElement).value),
    );
    box.appendChild(scope);
    scope.title = 'Search headlines only, or headlines with summary and excerpt text';
    return box;
}

export function renderToolbar(host: ArticleListRenderHost): HTMLElement {
    const toolbar = el('div', 'toolbar');
    const title = host.viewTitle();
    const watermark = el('div', 'watermark', title);
    watermark.setAttribute('aria-hidden', 'true');
    toolbar.appendChild(watermark);
    toolbar.appendChild(el('h2', 'sr-only', title));
    const actions = el('div', 'actions scroll-row');
    if (host.view.kind === 'search') actions.appendChild(renderSearchBox(host));
    const freshness = renderFreshness(host);
    if (freshness) actions.appendChild(freshness);
    actions.appendChild(
        labeledSelect(
            'sort',
            'Sort articles',
            host.sort,
            [
                ['hot', 'Hot'],
                ['newest', 'Newest'],
                ['oldest', 'Oldest'],
                ['need', 'Need'],
            ] as Array<[string, string]>,
            (e) => {
                host.sort = (e.target as HTMLSelectElement).value as ArticleSort;
                host.saveViewSettings();
            },
        ),
    );
    actions.appendChild(
        labeledSelect(
            'view-mode',
            'List view',
            host.listView,
            [
                ['detailed', 'Detailed List'],
                ['headline', 'Headline View'],
                ['cards', 'Cards'],
                ['slideshow', 'Slideshow'],
            ] as Array<[string, string]>,
            (e) => {
                host.listView = (e.target as HTMLSelectElement).value as ListViewType;
                host.saveViewSettings();
            },
        ),
    );
    if (host.listView === 'cards') {
        const select = labeledSelect(
            'view-mode',
            null,
            host.maxCardCols,
            [
                ['2', '2 cols'],
                ['3', '3 cols'],
                ['4', '4 cols'],
                ['5', '5 cols'],
                ['6', '6 cols'],
            ] as Array<[string, string]>,
            (e) => {
                host.maxCardCols = Number((e.target as HTMLSelectElement).value);
                host.saveViewSettings();
                host.updateCols();
            },
        );
        select.title = 'Maximum card columns';
        actions.appendChild(select);
    }
    actions.appendChild(
        labeledSelect(
            'page-size',
            'Articles at a time',
            host.pageSize,
            PAGE_SIZES.map((n) => [String(n), String(n)] as [string, string]),
            (e) => {
                host.pageSize = Number((e.target as HTMLSelectElement).value);
                host.saveViewSettings();
                // The reactive pageSize change triggers updated() -> handleUpdate,
                // which performs the single reset for the new view key. Calling
                // reset() here too would queue a redundant second load.
            },
        ),
    );
    actions.appendChild(actionButton('btn', 'Mark shown as read', host.onMarkShownRead.bind(host)));
    if (host.view.kind === 'folder' || host.view.kind === 'feed') {
        const priority = actionButton('btn', 'Must-read only', () => togglePriorityOnly(host));
        priority.setAttribute('aria-pressed', String(host.priorityOnly));
        priority.title = 'Show only articles combining interest, worthiness, and recency';
        actions.appendChild(priority);
    }
    actions.appendChild(actionButton('btn', 'Advanced', host.onToggleAdvanced.bind(host)));
    const refresh = el('button', 'btn refresh');
    refresh.title = 'Refresh';
    refresh.setAttribute('aria-label', host.refreshing ? 'Refreshing' : 'Refresh');
    if (host.refreshing) {
        const spinner = el('span', 'spinner');
        spinner.setAttribute('aria-hidden', 'true');
        refresh.appendChild(spinner);
    } else {
        refresh.textContent = '↻';
    }
    refresh.addEventListener('click', host.onRefresh.bind(host));
    actions.appendChild(refresh);
    const scroll = attachScrollArrows(actions);
    toolbar.append(scroll.left, actions, scroll.right);
    return toolbar;
}

export function actionButton(className: string, text: string, onClick: EventListener): HTMLButtonElement {
    const button = el('button', className, text);
    button.addEventListener('click', onClick);
    return button;
}

export function labeledSelect(
    className: string,
    ariaLabel: string | null,
    value: string | number,
    options: Array<[string, string]>,
    onChange: (e: Event) => void,
): HTMLElement {
    const label = el('label', className);
    const select = document.createElement('select');
    if (ariaLabel !== null) select.setAttribute('aria-label', ariaLabel);
    for (const [val, text] of options) {
        const option = document.createElement('option');
        option.value = val;
        option.textContent = text;
        select.appendChild(option);
    }
    select.value = String(value);
    select.addEventListener('change', onChange);
    label.appendChild(select);
    return label;
}

/** "Updated 2m ago" — empty until a feed reports a fetch. */
export function renderFreshness(host: ArticleListRenderHost): HTMLElement | null {
    const label = host.freshnessLabel();
    if (!label) return null;
    return el('span', 'freshness', label);
}
