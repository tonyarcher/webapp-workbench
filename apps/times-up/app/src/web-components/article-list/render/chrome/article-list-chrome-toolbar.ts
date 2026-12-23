import {
    canUndoCatchUp,
    runCatchUpAction,
    setCatchUpBudget,
    undoCatchUpAction,
} from '../../loading/article-list-catch-up';
import { CATCH_UP_BUDGETS } from '../../../../services/reading/catch-up';
import type { ArticleSort, ListViewType } from '../../../../packages/core/types';
import { el } from '../../interaction/article-list-dom';
import type { ArticleListRenderHost } from '../article-list-render';
import { togglePriorityOnly } from '../../interaction/article-list-host-handlers';
import { attachScrollArrows } from '../../../scroll-arrows';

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
    toolbar.appendChild(el('h2', undefined, host.viewTitle()));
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
    actions.appendChild(actionButton('btn', 'Mark shown as read', host.onMarkShownRead.bind(host)));
    if (host.view.kind === 'folder' || host.view.kind === 'feed') {
        const priority = actionButton('btn', 'Must-read only', () => togglePriorityOnly(host));
        priority.setAttribute('aria-pressed', String(host.priorityOnly));
        priority.title = 'Show only articles combining interest, worthiness, and recency';
        actions.appendChild(priority);
    }
    // Minutes stay beside the button they size; the select shows the budget,
    // so the button label does not repeat it.
    const catchUpGroup = el('span', 'catch-up-group');
    const catchUpBudget = labeledSelect(
        'catch-up-budget',
        'Catch-up minutes',
        host.catchUpBudget,
        CATCH_UP_BUDGETS.map((minutes) => [String(minutes), `${minutes} min`]),
        (e) => setCatchUpBudget(host, Number((e.target as HTMLSelectElement).value)),
    );
    catchUpBudget.title = 'Minutes of unread reading to keep in this folder';
    catchUpGroup.append(
        catchUpBudget,
        actionButton('btn', 'Catch me up', () => void runCatchUpAction(host)),
    );
    actions.appendChild(catchUpGroup);
    if (canUndoCatchUp(host.view)) {
        actions.appendChild(actionButton('btn', 'Undo catch-up', () => void undoCatchUpAction(host)));
    }
    actions.appendChild(actionButton('btn', 'Advanced', host.onToggleAdvanced.bind(host)));
    const refresh = el('button', 'btn refresh');
    if (host.refreshing) {
        const spinner = el('span', 'spinner');
        spinner.setAttribute('aria-hidden', 'true');
        refresh.appendChild(spinner);
        refresh.appendChild(document.createTextNode('Refreshing…'));
    } else {
        refresh.textContent = 'Refresh';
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
