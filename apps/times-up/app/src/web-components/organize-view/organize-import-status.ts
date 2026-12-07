import type { ImportBatchStatus, ImportCandidateJson } from '../../services/api/system/api-interests';
import { element } from './organize-view-dom';

export function importBatchStatusText(status: ImportBatchStatus): string {
    return `${status.state}: ${status.parsed} parsed · ${status.resolved} resolved · ${status.discovered} discovered · ${status.failed} failed · ${status.pending} pending`;
}

export function renderImportBatchStatus(status: ImportBatchStatus, onCancel: () => void): HTMLElement {
    const node = element('div');
    node.appendChild(element('p', undefined, importBatchStatusText(status)));
    if (status.state === 'running') {
        const cancel = element('button', 'btn', 'Cancel import');
        cancel.type = 'button';
        cancel.addEventListener('click', onCancel);
        node.appendChild(cancel);
    }
    return node;
}

export function renderImportBatchResults(results: ImportCandidateJson[] | null): HTMLElement | null {
    if (!results || results.length === 0) return null;
    const node = element('div', 'interest-batch-results');
    node.appendChild(element('h4', undefined, 'Partial results'));
    const table = element('table');
    const caption = element('caption', undefined, 'Discovered source candidates');
    table.appendChild(caption);
    const head = element('thead');
    const heading = element('tr');
    for (const label of ['Label', 'State', 'Host', 'Retry due']) {
        const cell = element('th', undefined, label);
        cell.scope = 'col';
        heading.appendChild(cell);
    }
    head.appendChild(heading);
    table.appendChild(head);
    const body = element('tbody');
    for (const result of results) body.appendChild(resultRow(result));
    table.appendChild(body);
    node.appendChild(table);
    return node;
}

function resultRow(result: ImportCandidateJson): HTMLTableRowElement {
    const row = element('tr');
    const label = element('th', undefined, result.label);
    label.scope = 'row';
    row.appendChild(label);
    for (const value of [candidateState(result), result.host ?? '—', formatTime(result.nextAttemptAt)]) {
        row.appendChild(element('td', undefined, value));
    }
    return row;
}

function candidateState(result: ImportCandidateJson): string {
    if (result.skippedAt !== null) return 'skipped';
    if (result.validated) return 'discovered';
    if (result.resolved) return 'resolved';
    if (result.lastCheckedAt !== null) return 'waiting';
    return 'pending';
}

function formatTime(value: number | null): string {
    if (value === null) return '—';
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString() : '—';
}
