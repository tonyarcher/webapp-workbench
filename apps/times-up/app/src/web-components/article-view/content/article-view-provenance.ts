import type {
    ArticleProvenance,
    EvidenceItem,
    LinkedEntity,
    ProvenanceSource,
} from '../../../services/api/articles/api-provenance';
import { formatNumberValue, parseNumbers } from '../../../services/filters/numbers';
import type { Board } from '../../../packages/core/types';
import type { SourceInfoResult } from '../../../services/api';
import { el } from '../chrome/article-view-dom';

export interface ProvenanceHost {
    provenance: ArticleProvenance | null;
    provenanceLoading: boolean;
    provenanceOpen: boolean;
    sourceInfo: SourceInfoResult | null;
    onToggleProvenance(): void;
    /** Evidence id whose board picker is open, if any. */
    evidencePickerFor: string | null;
    evidenceBoards: Board[];
    onCopyProvenance: () => void;
    onToggleEvidencePicker(item: EvidenceItem): void;
    onPinEvidence(board: Board, item: EvidenceItem): void;
}

/** Evidence section for the article panel. All text comes from the API as verbatim slices. */
export function buildProvenance(host: ProvenanceHost): Node[] {
    const section = el('section', 'provenance');
    section.setAttribute('aria-label', 'Evidence');
    const head = el('div', 'provenance-head');
    head.appendChild(el('h2', undefined, 'Evidence'));
    const toggle = el('button', 'btn provenance-toggle', host.provenanceOpen ? 'Hide' : 'Run evidence');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(host.provenanceOpen));
    toggle.addEventListener('click', host.onToggleProvenance);
    head.appendChild(toggle);
    section.appendChild(head);
    if (!host.provenanceOpen) return [section];
    if (host.provenanceLoading) {
        section.appendChild(el('div', 'skl skl-short'));
        return [section];
    }
    const data = host.provenance;
    if (!data) return [section];
    const copy = el('button', 'provenance-copy', 'Copy markdown');
    copy.addEventListener('click', host.onCopyProvenance);
    section.appendChild(copy);

    const origin = data.source.sourceKind ?? data.source.connectorId;
    section.appendChild(el('p', 'provenance-source', `${data.source.feedTitle}${origin ? ` · ${origin}` : ''}`));
    appendSourceInfo(section, host.sourceInfo);
    appendEntities(section, data.entities);
    appendOtherSources(section, data.otherSources);
    appendList(section, host, 'Quotes', data.quotes, 'No quotes found for this article.');
    appendList(section, host, 'Figures', data.figures, 'No figures found for this article.');
    return [section];
}

/** Connector bookkeeping for the article's feed: what ran, when, and what it can do. */
function appendSourceInfo(section: HTMLElement, info: SourceInfoResult | null): void {
    if (!info) return;
    section.appendChild(el('h3', 'provenance-label', 'Source'));
    const connector = info.connectorId
        ? `Connector ${info.connectorId}${info.connectorVersion ? ` v${info.connectorVersion}` : ''}`
        : `Kind ${info.sourceKind}`;
    section.appendChild(el('p', 'provenance-empty', connector));
    const caps = capabilityWords(info);
    if (caps) section.appendChild(el('p', 'provenance-empty', caps));
    const ran = formatWhen(info.lastRunAt);
    if (ran) section.appendChild(el('p', 'provenance-empty', `Last fetched ${ran}`));
    const next = formatWhen(info.nextAttemptAt);
    if (next) section.appendChild(el('p', 'provenance-empty', `Next attempt ${next}`));
    const blocked = formatWhen(info.blockedByRobotsAt);
    if (blocked) {
        section.appendChild(el('p', 'provenance-empty', `Blocked by the site's robots.txt since ${blocked}`));
        return;
    }
    if (info.consecutiveFailures > 0) {
        section.appendChild(el('p', 'provenance-empty', `${info.consecutiveFailures} consecutive failures`));
    }
    if (info.lastError) section.appendChild(el('p', 'provenance-empty', `Last error: ${info.lastError}`));
}

function capabilityWords(info: SourceInfoResult): string {
    const caps = info.capabilities;
    const words: string[] = [];
    if (caps.supportsPush) words.push('push');
    if (caps.supportsAuth) words.push('authenticated API');
    if (caps.supportsIncremental) words.push('incremental');
    if (caps.bestEffort) words.push('best-effort');
    return words.join(' · ');
}

function formatWhen(iso: string | null | undefined): string {
    if (!iso) return '';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

/** Dossier links for this row. The key matches the M2 entity index. */
function appendEntities(section: HTMLElement, entities: LinkedEntity[]): void {
    if (entities.length === 0) return;
    section.appendChild(el('h3', 'provenance-label', 'Linked entities'));
    const list = el('ul', 'provenance-entities');
    for (const entity of entities) {
        const li = el('li', 'provenance-entity', entity.label);
        li.dataset['entityKey'] = entity.key;
        li.dataset['entityKind'] = entity.kind;
        list.appendChild(li);
    }
    section.appendChild(list);
}

/** The same story from other subscribed feeds. */
function appendOtherSources(section: HTMLElement, sources: ProvenanceSource[]): void {
    if (sources.length === 0) return;
    section.appendChild(el('h3', 'provenance-label', 'Also published by'));
    const list = el('ul', 'provenance-others');
    for (const source of sources) {
        const li = el('li', 'provenance-other', source.feedTitle || source.feedId);
        li.dataset['articleId'] = source.articleId;
        list.appendChild(li);
    }
    section.appendChild(list);
}

function appendList(
    section: HTMLElement,
    host: ProvenanceHost,
    label: string,
    items: EvidenceItem[],
    empty: string,
): void {
    section.appendChild(el('h3', 'provenance-label', label));
    if (items.length === 0) {
        section.appendChild(el('p', 'provenance-empty', empty));
        return;
    }
    const list = el('ul', 'provenance-list');
    for (const item of items) {
        list.appendChild(buildItem(host, item));
    }
    section.appendChild(list);
}

function buildItem(host: ProvenanceHost, item: EvidenceItem): HTMLLIElement {
    const li = el('li', 'provenance-item');
    li.dataset['evidenceId'] = item.id;
    li.appendChild(el('blockquote', undefined, item.text));
    if (item.kind === 'figure') {
        const chips = numberChips(item.text);
        if (chips) li.appendChild(chips);
    }
    const pin = el('button', 'provenance-pin', 'Pin to board');
    pin.setAttribute('aria-label', `Pin this ${item.kind} to a board`);
    pin.setAttribute('aria-expanded', String(host.evidencePickerFor === item.id));
    pin.addEventListener('click', () => host.onToggleEvidencePicker(item));
    li.appendChild(pin);
    if (host.evidencePickerFor === item.id) li.appendChild(buildPicker(host, item));
    return li;
}

function numberChips(text: string): HTMLElement | null {
    const parsed = parseNumbers(text);
    if (parsed.length === 0) return null;
    const wrap = el('div', 'number-chips');
    for (const hit of parsed) {
        const chip = el('span', 'number-chip', formatNumberValue(hit));
        chip.title = hit.raw;
        wrap.appendChild(chip);
    }
    return wrap;
}

function buildPicker(host: ProvenanceHost, item: EvidenceItem): HTMLElement {
    const picker = el('div', 'evidence-picker');
    if (host.evidenceBoards.length === 0) {
        picker.appendChild(
            el('span', 'evidence-picker-empty', 'No boards yet. Create one from the Boards view, then pin.'),
        );
        return picker;
    }
    for (const board of host.evidenceBoards) {
        const button = el('button', 'evidence-picker-board', board.title);
        button.addEventListener('click', () => host.onPinEvidence(board, item));
        picker.appendChild(button);
    }
    return picker;
}
