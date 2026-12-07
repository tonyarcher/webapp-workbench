import {
    acceptedInterestCount,
    filterReviewRows,
    reviewLabel,
    type InterestImportFilter,
    type InterestImportKind,
    type InterestImportReview,
    type InterestImportRow,
    type ReviewDisposition,
} from '../../services/interests/interest-import-workbench';
import { element } from './organize-view-dom';

export interface InterestReviewHandlers {
    filter(next: InterestImportFilter): void;
    disposition(id: string, next: ReviewDisposition): void;
    acceptKind(kind: InterestImportKind): void;
}

export function renderInterestReview(
    review: InterestImportReview,
    filter: InterestImportFilter,
    handlers: InterestReviewHandlers,
): HTMLElement {
    const node = element('div', 'interest-review');
    node.appendChild(reviewSummary(review));
    node.appendChild(reviewFilters(filter, handlers));
    const bulk = element('div', 'interest-review-bulk');
    bulk.append(
        actionButton('Accept all valid topics', () => handlers.acceptKind('topics')),
        actionButton('Accept all valid sources', () => handlers.acceptKind('sources')),
    );
    node.appendChild(bulk);

    const rows = filterReviewRows(review, filter);
    const list = element('ul', 'interest-review-list');
    list.tabIndex = 0;
    list.setAttribute('aria-label', 'Review rows');
    list.addEventListener('keydown', (event) => moveReviewFocus(event, list));
    if (rows.length === 0)
        list.appendChild(element('li', 'interest-review-empty', 'No rows match the review filters.'));
    for (const row of rows) list.appendChild(reviewRow(row, handlers));
    node.appendChild(list);
    return node;
}

function reviewSummary(review: InterestImportReview): HTMLElement {
    const node = element('div', 'interest-review-summary');
    node.appendChild(element('p', undefined, summaryLine('Topics', review.topics)));
    node.appendChild(element('p', undefined, summaryLine('Sources', review.sources)));
    const accepted = acceptedInterestCount(review);
    const skipped = review.rows.filter((row) => row.disposition === 'skip').length;
    const quarantined = review.rows.filter((row) => row.disposition === 'quarantine').length;
    const overrides = review.rows.filter((row) => row.overridden).length;
    node.appendChild(
        element(
            'p',
            'interest-selection-count',
            `${accepted} accepted · ${skipped} skipped · ${quarantined} quarantined · ${overrides} overrides`,
        ),
    );
    return node;
}

function summaryLine(label: string, summary: InterestImportReview['topics']): string {
    return `${label}: ${summary.count} lines, ${summary.unique} unique, ${summary.duplicates} duplicates, ${summary.quarantined} quarantined.`;
}

function reviewFilters(filter: InterestImportFilter, handlers: InterestReviewHandlers): HTMLElement {
    const node = element('div', 'interest-review-filters');
    const searchLabel = element('label', undefined, 'Filter review rows');
    const search = element('input');
    search.type = 'search';
    search.dataset['reviewFilter'] = 'text';
    search.value = filter.text;
    search.addEventListener('input', () => handlers.filter({ ...filter, text: search.value }));
    searchLabel.appendChild(search);

    const kindLabel = element('label', undefined, 'Review kind');
    const kind = select(
        [
            ['all', 'All kinds'],
            ['topics', 'Topics'],
            ['sources', 'Sources'],
        ],
        filter.kind,
        (value) => handlers.filter({ ...filter, kind: value as InterestImportFilter['kind'] }),
    );
    kind.dataset['reviewFilter'] = 'kind';
    kindLabel.appendChild(kind);

    const dispositionLabel = element('label', undefined, 'Review disposition');
    const disposition = select(
        [
            ['all', 'All decisions'],
            ['accept', 'Accepted'],
            ['skip', 'Skipped'],
            ['quarantine', 'Quarantined'],
        ],
        filter.disposition,
        (value) => handlers.filter({ ...filter, disposition: value as InterestImportFilter['disposition'] }),
    );
    disposition.dataset['reviewFilter'] = 'disposition';
    dispositionLabel.appendChild(disposition);
    node.append(searchLabel, kindLabel, dispositionLabel);
    return node;
}

function reviewRow(row: InterestImportRow, handlers: InterestReviewHandlers): HTMLElement {
    const node = element('li', `interest-review-row ${row.disposition}`);
    node.dataset['reviewId'] = row.id;
    const main = element('div', 'interest-review-main');
    main.appendChild(element('span', 'interest-review-label', reviewLabel(row)));
    const kind = row.kind === 'topics' ? 'Topic' : 'Source';
    const occurrences = row.count === 1 ? '1 occurrence' : `${row.count} occurrences`;
    main.appendChild(element('span', 'interest-review-meta', `${kind} · ${occurrences}`));
    if (row.reason) main.appendChild(element('span', 'interest-review-reason', row.reason));
    node.appendChild(main);

    const actions = element('div', 'interest-review-actions');
    if (row.reason) {
        if (row.overridden) {
            actions.append(
                reviewButton(row, 'quarantine', 'Undo override', handlers),
                reviewButton(row, 'skip', 'Skip', handlers),
            );
        } else {
            actions.append(
                reviewButton(row, 'skip', 'Skip', handlers),
                reviewButton(row, 'accept', 'Override quarantine', handlers),
            );
        }
    } else {
        actions.append(reviewButton(row, 'accept', 'Accept', handlers), reviewButton(row, 'skip', 'Skip', handlers));
    }
    node.appendChild(actions);
    return node;
}

function reviewButton(
    row: InterestImportRow,
    disposition: ReviewDisposition,
    label: string,
    handlers: InterestReviewHandlers,
): HTMLButtonElement {
    const button = actionButton(`${label} ${reviewLabel(row)}`, () => handlers.disposition(row.id, disposition));
    button.dataset['reviewAction'] = disposition;
    button.setAttribute('aria-pressed', String(row.disposition === disposition));
    return button;
}

function actionButton(label: string, onClick: () => void): HTMLButtonElement {
    const button = element('button', 'btn', label);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
}

function select(options: Array<[string, string]>, value: string, onChange: (value: string) => void): HTMLSelectElement {
    const node = element('select');
    for (const [optionValue, label] of options) {
        const option = element('option', undefined, label);
        option.value = optionValue;
        node.appendChild(option);
    }
    node.value = value;
    node.addEventListener('change', () => onChange(node.value));
    return node;
}

function moveReviewFocus(event: KeyboardEvent, list: HTMLElement): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...list.querySelectorAll<HTMLButtonElement>('[data-review-action]')];
    if (buttons.length === 0) return;
    event.preventDefault();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
        event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? buttons.length - 1
              : Math.min(buttons.length - 1, Math.max(0, current + (event.key === 'ArrowDown' ? 1 : -1)));
    buttons[next]?.focus();
}
