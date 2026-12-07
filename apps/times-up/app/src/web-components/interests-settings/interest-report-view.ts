import type { InterestImportReport, InterestReportRow } from '../../services/api/system/api-interests';

/** Render report values only as text. Feed URLs are deliberately not links. */
export function renderInterestReport(document: Document, report: InterestImportReport): HTMLTableElement {
    const table = document.createElement('table');
    const caption = document.createElement('caption');
    const generatedAt = new Date(report.generatedAt);
    caption.textContent =
        'Import report' + (Number.isFinite(generatedAt.getTime()) ? ' · ' + generatedAt.toISOString() : '');
    table.appendChild(caption);
    const head = document.createElement('thead');
    const headingRow = document.createElement('tr');
    for (const label of ['Label', 'Kind', 'Key', 'Decision', 'Reason', 'Weight', 'Host', 'Feed URL']) {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = label;
        headingRow.appendChild(cell);
    }
    head.appendChild(headingRow);
    table.appendChild(head);
    const body = document.createElement('tbody');
    for (const row of report.rows) body.appendChild(reportRow(document, row));
    table.appendChild(body);
    return table;
}

function reportRow(document: Document, row: InterestReportRow): HTMLTableRowElement {
    const element = document.createElement('tr');
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = row.label;
    element.appendChild(label);
    for (const value of [
        row.kind,
        row.key,
        row.decision,
        row.reason,
        String(row.weight),
        row.host ?? '—',
        row.feedUrl ?? '—',
    ]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        element.appendChild(cell);
    }
    return element;
}
