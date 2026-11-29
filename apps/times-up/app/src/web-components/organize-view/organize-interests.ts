import {
    cancelImportBatch,
    fetchImportBatch,
    importInterests,
    previewInterests,
    type ImportBatchStatus,
    type ImportReport,
    type ImportResult,
} from '../../services/api-interests';
import { element } from './organize-view-dom';

/** R1 import state survives Organize repaints and is cleared when the view disconnects. */
let topics = '';
let sources = '';
let report: ImportResult | null = null;
let batchStatus: ImportBatchStatus | null = null;
let busy = false;
let pollTimer: number | null = null;
let pollDelay = 1_000;

export function clearInterestImport(): void {
    topics = '';
    sources = '';
    report = null;
    batchStatus = null;
    busy = false;
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    pollTimer = null;
    pollDelay = 1_000;
}

interface InterestImportHost {
    status(text: string, error?: boolean): void;
    connected?(): boolean;
}

/** R1 review-before-apply panel. Preview is read-only; only Apply writes. */
export function renderInterestImport(host: InterestImportHost): HTMLElement {
    const section = element('section', 'interest-import');
    section.append(element('h3', undefined, 'Import followed topics and sources'));
    section.append(
        element(
            'p',
            'intro',
            'Paste or upload the two Google News export lists. Preview the counts and quarantined labels before anything is saved.',
        ),
    );

    const topicsInput = textarea('Topics', 'topics', topics, (value) => {
        topics = value;
        invalidate();
    });
    const sourcesInput = textarea('Sources', 'sources', sources, (value) => {
        sources = value;
        invalidate();
    });
    section.append(
        topicsInput,
        fileInput('Upload topics', (value) => {
            topics = value;
            invalidate();
        }),
        sourcesInput,
        fileInput('Upload sources', (value) => {
            sources = value;
            invalidate();
        }),
    );

    const actions = element('div', 'interest-import-actions');
    const preview = element('button', 'btn', 'Review import');
    preview.type = 'button';
    preview.dataset['interestPreview'] = '';
    preview.disabled = busy;
    const apply = element('button', 'btn primary', 'Apply import');
    apply.type = 'button';
    apply.dataset['interestApply'] = '';
    apply.disabled = busy || !report;
    actions.append(preview, apply);
    section.appendChild(actions);

    const reportNode = element('div', 'interest-import-report');
    reportNode.setAttribute('aria-live', 'polite');
    if (report) reportNode.appendChild(importReport(report));
    section.appendChild(reportNode);
    const batchNode = element('div', 'interest-import-batch');
    batchNode.setAttribute('aria-live', 'polite');
    if (batchStatus) batchNode.appendChild(batchStatusView(host, batchStatus));
    section.appendChild(batchNode);

    function invalidate(): void {
        report = null;
        batchStatus = null;
        if (pollTimer !== null) window.clearTimeout(pollTimer);
        pollTimer = null;
        apply.disabled = true;
        reportNode.replaceChildren();
        batchNode.replaceChildren();
    }

    function setBusy(value: boolean): void {
        busy = value;
        preview.disabled = value;
        apply.disabled = value || !report;
    }

    function startPolling(batchId: string): void {
        pollDelay = 1_000;
        void pollOnce(batchId);
    }

    async function pollOnce(batchId: string): Promise<void> {
        try {
            const status = await fetchImportBatch(batchId);
            if (host.connected?.() === false) return;
            batchStatus = status;
            batchNode.replaceChildren(batchStatusView(host, status));
            host.status(batchStatusText(status));
            if (status.state === 'running' && document.visibilityState !== 'hidden') {
                pollTimer = window.setTimeout(() => void pollOnce(batchId), pollDelay);
                pollDelay = Math.min(pollDelay * 2, 10_000);
            }
        } catch (err) {
            if (host.connected?.() === false) return;
            host.status(err instanceof Error ? err.message : 'Import status failed', true);
        }
    }

    preview.addEventListener('click', () => {
        if (busy) return;
        setBusy(true);
        void previewInterests(topics, sources)
            .then((next) => {
                if (host.connected?.() === false) return;
                report = next;
                reportNode.replaceChildren(importReport(next));
                setBusy(false);
                host.status('Preview ready. Nothing has been saved.');
            })
            .catch((err: unknown) => {
                if (host.connected?.() === false) return;
                report = null;
                reportNode.replaceChildren();
                setBusy(false);
                host.status(err instanceof Error ? err.message : 'Preview failed', true);
            })
            .finally(() => setBusy(false));
    });

    apply.addEventListener('click', () => {
        if (busy || !report) return;
        setBusy(true);
        void importInterests(topics, sources)
            .then((next) => {
                if (host.connected?.() === false) return;
                report = next;
                reportNode.replaceChildren(importReport(next));
                setBusy(false);
                if (next.batchId) startPolling(next.batchId);
                host.status(
                    next.applied
                        ? `Imported ${next.topics.unique} topics and ${next.sources.unique} sources.`
                        : 'Already imported. No duplicate interests were created.',
                );
            })
            .catch((err: unknown) => {
                setBusy(false);
                if (host.connected?.() !== false)
                    host.status(err instanceof Error ? err.message : 'Import failed', true);
            })
            .finally(() => setBusy(false));
    });

    return section;
}

function batchStatusText(status: ImportBatchStatus): string {
    return `${status.state}: ${status.parsed} parsed · ${status.resolved} resolved · ${status.discovered} discovered · ${status.failed} failed · ${status.pending} pending`;
}

function batchStatusView(host: InterestImportHost, status: ImportBatchStatus): HTMLElement {
    const node = element('div');
    node.appendChild(element('p', undefined, batchStatusText(status)));
    if (status.state === 'running') {
        const cancel = element('button', 'btn', 'Cancel import');
        cancel.type = 'button';
        cancel.addEventListener('click', () => {
            cancel.disabled = true;
            void cancelImportBatch(status.id)
                .then((ok) => {
                    if (!ok || host.connected?.() === false) return;
                    batchStatus = { ...status, state: 'stopped' };
                    host.status('Import cancelled. Discovered candidates were kept.');
                })
                .catch((err: unknown) => {
                    if (host.connected?.() !== false)
                        host.status(err instanceof Error ? err.message : 'Cancel failed', true);
                });
        });
        node.appendChild(cancel);
    }
    return node;
}

function textarea(
    label: string,
    kind: 'topics' | 'sources',
    value: string,
    onInput: (value: string) => void,
): HTMLElement {
    const field = element('fieldset');
    const legend = element('legend', undefined, label);
    const input = element('textarea');
    input.rows = 6;
    input.value = value;
    input.placeholder = `${label} (one per line)`;
    input.setAttribute('aria-label', label);
    input.dataset[`interest${kind === 'topics' ? 'Topics' : 'Sources'}`] = '';
    input.addEventListener('input', () => onInput(input.value));
    field.append(legend, input);
    return field;
}

function fileInput(label: string, onText: (text: string) => void): HTMLElement {
    const wrap = element('label', 'interest-file');
    wrap.append(document.createTextNode(label));
    const input = element('input');
    input.type = 'file';
    input.accept = '.txt,text/plain';
    input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return;
        void file
            .text()
            .then(onText)
            .catch(() => undefined)
            .finally(() => {
                input.value = '';
            });
    });
    wrap.appendChild(input);
    return wrap;
}

function importReport(result: ImportResult): HTMLElement {
    const node = element('div');
    node.append(reportLine('Topics', result.topics), reportLine('Sources', result.sources));
    const top = [...result.topics.top, ...result.sources.top];
    if (top.length) node.appendChild(element('p', 'interest-top', `Top labels: ${top.join(' · ')}`));
    const rows = [...result.topics.quarantinedRows, ...result.sources.quarantinedRows];
    if (rows.length) {
        node.appendChild(element('h4', undefined, 'Quarantined'));
        const list = element('ul', 'interest-quarantine');
        for (const row of rows) list.appendChild(element('li', undefined, `${row.label}: ${row.reason}`));
        node.appendChild(list);
    }
    return node;
}

function reportLine(label: string, report: ImportReport): HTMLElement {
    return element(
        'p',
        undefined,
        `${label}: ${report.count} lines, ${report.unique} unique, ${report.duplicates} duplicates, ${report.quarantined} quarantined.`,
    );
}
