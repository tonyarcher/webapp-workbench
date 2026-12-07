import { CORRECTION_LABELS, type CorrectionKind } from '../../services/filters/corrections';
import type { CorrectionRow } from '../../services/api/articles/api-corrections';
import { formatDate } from '../../packages/util/dates';

/** Brief-view callbacks for the corrections card (L5). */
export interface CorrectionsHost {
    corrections: CorrectionRow[];
    onOpenCorrection(row: CorrectionRow): void;
}

function kindLabel(kind: string): string {
    return CORRECTION_LABELS[kind as CorrectionKind] ?? 'Correction';
}

/** Corrections & updates section for the daily brief; null when empty. */
export function buildCorrectionsCard(host: CorrectionsHost): HTMLElement | null {
    if (host.corrections.length === 0) return null;
    const card = document.createElement('section');
    card.className = 'corrections-card';
    const heading = document.createElement('h3');
    heading.textContent = 'Corrections & updates';
    card.appendChild(heading);
    const list = document.createElement('ul');
    list.className = 'corrections-list';
    for (const row of host.corrections) list.appendChild(buildCorrectionRow(host, row));
    card.appendChild(list);
    return card;
}

function buildCorrectionRow(host: CorrectionsHost, row: CorrectionRow): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'correction-row';
    const badge = document.createElement('span');
    badge.className = `correction-kind correction-kind-${row.kind}`;
    badge.textContent = kindLabel(row.kind);
    li.appendChild(badge);
    const open = document.createElement('button');
    open.className = 'correction-title';
    open.type = 'button';
    open.textContent = row.title;
    open.addEventListener('click', () => host.onOpenCorrection(row));
    li.appendChild(open);
    const snippet = document.createElement('span');
    snippet.className = 'correction-snippet';
    snippet.textContent = row.snippet;
    li.appendChild(snippet);
    const meta = document.createElement('span');
    meta.className = 'correction-meta';
    meta.textContent = `${row.feedTitle ?? ''}${row.feedTitle ? ' · ' : ''}${formatDate(row.publishedAt)}`;
    li.appendChild(meta);
    return li;
}
