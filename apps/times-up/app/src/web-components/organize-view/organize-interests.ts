import {
    addInterest,
    cancelImportBatch,
    fetchImportBatch,
    fetchImportBatchResults,
    importInterests,
    type ImportBatchStatus,
    type ImportCandidateJson,
} from '../../services/api-interests';
import {
    buildInterestImportPayload,
    hasAcceptedInterestRows,
    parseInterestImport,
    setReviewDisposition,
    acceptAllReviewKind,
    type InterestImportFilter,
    type InterestImportReview,
    type ReviewDisposition,
} from '../../services/interest-import-workbench';
import { renderInterestReview } from './organize-interest-review';
import { importBatchStatusText, renderImportBatchResults, renderImportBatchStatus } from './organize-import-status';
import { element } from './organize-view-dom';

const INITIAL_POLL_DELAY_MS = 1_000;
const MAX_POLL_DELAY_MS = 10_000;
const INTEREST_INPUT_ROWS = 6;

export interface InterestImportState {
    topics: string;
    sources: string;
    review: InterestImportReview | null;
    filter: InterestImportFilter;
    busy: boolean;
    batchStatus: ImportBatchStatus | null;
    batchResults: ImportCandidateJson[] | null;
    queuedBatchId: string | null;
    pollTimer: number | null;
    pollDelay: number;
    visibilityHandler: (() => void) | null;
    applyController: AbortController | null;
}

export function createInterestImportState(): InterestImportState {
    return {
        topics: '',
        sources: '',
        review: null,
        filter: { text: '', kind: 'all', disposition: 'all' },
        busy: false,
        batchStatus: null,
        batchResults: null,
        queuedBatchId: null,
        pollTimer: null,
        pollDelay: 1_000,
        visibilityHandler: null,
        applyController: null,
    };
}

export function clearInterestImportState(state: InterestImportState): void {
    state.applyController?.abort();
    state.applyController = null;
    stopPolling(state);
    Object.assign(state, createInterestImportState());
}

interface InterestImportHost {
    status(text: string, error?: boolean): void;
    connected?(): boolean;
}

/** Review stays read-only until Apply. Organize owns this state across repaints. */
export function renderInterestImport(host: InterestImportHost, state: InterestImportState): HTMLElement {
    const section = element('section', 'interest-import');
    section.append(element('h3', undefined, 'Import followed topics and sources'));
    section.append(
        element(
            'p',
            'intro',
            'Paste or upload the two Google News export lists. Review every row before anything is saved.',
        ),
        element('p', 'intro', 'Quarantine overrides become manual interests. They do not enter source resolution.'),
    );

    const topicsInput = textarea('Topics', 'topics', state.topics, state.busy, (value) => {
        state.topics = value;
        invalidate();
    });
    const sourcesInput = textarea('Sources', 'sources', state.sources, state.busy, (value) => {
        state.sources = value;
        invalidate();
    });
    section.append(
        topicsInput,
        fileInput(
            'Upload topics',
            state.busy,
            (value) => {
                if (state.busy) return;
                state.topics = value;
                invalidate();
            },
            host,
        ),
        sourcesInput,
        fileInput(
            'Upload sources',
            state.busy,
            (value) => {
                if (state.busy) return;
                state.sources = value;
                invalidate();
            },
            host,
        ),
    );

    const actions = element('div', 'interest-import-actions');
    const reviewButton = element('button', 'btn', 'Review import');
    reviewButton.type = 'button';
    reviewButton.dataset['interestPreview'] = '';
    reviewButton.disabled = state.busy;
    const apply = element('button', 'btn primary', 'Apply import');
    apply.type = 'button';
    apply.dataset['interestApply'] = '';
    apply.disabled = state.busy || !state.review || !hasAcceptedInterestRows(state.review);
    const cancel = element('button', 'btn', 'Cancel import');
    cancel.type = 'button';
    cancel.dataset['interestCancel'] = '';
    cancel.disabled = !canCancelImport(state);
    actions.append(reviewButton, apply, cancel);
    section.appendChild(actions);

    const reportNode = element('div', 'interest-import-report');
    reportNode.setAttribute('aria-live', 'polite');
    const batchNode = element('div', 'interest-import-batch');
    batchNode.setAttribute('aria-live', 'polite');
    section.append(reportNode, batchNode);

    function invalidate(): void {
        state.review = null;
        state.batchStatus = null;
        state.batchResults = null;
        state.queuedBatchId = null;
        stopPolling(state);
        reportNode.replaceChildren();
        batchNode.replaceChildren();
        apply.disabled = true;
        reviewButton.disabled = state.busy;
    }

    function renderReview(): void {
        const focus = captureReviewFocus();
        if (!state.review) {
            reportNode.replaceChildren();
            apply.disabled = true;
            return;
        }
        reportNode.replaceChildren(
            renderInterestReview(state.review, state.filter, {
                filter: (next) => {
                    state.filter = next;
                    renderReview();
                },
                disposition: (id, next) => {
                    if (!state.review) return;
                    state.review = setReviewDisposition(state.review, id, next);
                    renderReview();
                },
                acceptKind: (kind) => {
                    if (!state.review) return;
                    state.review = acceptAllReviewKind(state.review, kind);
                    renderReview();
                },
            }),
        );
        apply.disabled = state.busy || !hasAcceptedInterestRows(state.review);
        restoreReviewFocus(reportNode, focus);
    }

    function setBusy(value: boolean): void {
        state.busy = value;
        reviewButton.disabled = value;
        apply.disabled = value || !state.review || !hasAcceptedInterestRows(state.review);
        const topicsArea = topicsInput.querySelector<HTMLTextAreaElement>('textarea');
        const sourcesArea = sourcesInput.querySelector<HTMLTextAreaElement>('textarea');
        if (topicsArea) topicsArea.disabled = value;
        if (sourcesArea) sourcesArea.disabled = value;
        cancel.disabled = !canCancelImport(state);
    }

    reviewButton.addEventListener('click', () => {
        if (state.busy) return;
        state.review = parseInterestImport(state.topics, state.sources);
        state.filter = { text: '', kind: 'all', disposition: 'all' };
        renderReview();
        host.status(
            state.review.rows.length
                ? `${state.review.rows.length} rows ready. Nothing has been saved.`
                : 'No follow labels found. Add at least one topic or source.',
        );
    });

    apply.addEventListener('click', () => {
        if (state.busy || !state.review) return;
        void applyReview(host, state, setBusy);
    });

    cancel.addEventListener('click', () => {
        if (state.queuedBatchId) {
            state.applyController?.abort();
            state.applyController = null;
            setBusy(false);
            void cancelQueuedBatch(host, state, state.queuedBatchId);
            return;
        }
        if (state.applyController) {
            state.applyController.abort();
            state.applyController = null;
            setBusy(false);
            host.status('Import cancelled before queueing.');
            return;
        }
        if (state.batchStatus) void cancelBatch(host, state, state.batchStatus);
    });

    renderReview();
    const currentBatch = state.batchStatus;
    if (currentBatch) {
        batchNode.appendChild(renderImportBatchStatus(currentBatch, () => void cancelBatch(host, state, currentBatch)));
        const results = renderImportBatchResults(state.batchResults);
        if (results) batchNode.appendChild(results);
    }
    return section;
}

async function applyReview(
    host: InterestImportHost,
    state: InterestImportState,
    setBusy: (value: boolean) => void,
): Promise<void> {
    if (!state.review) return;
    const payload = buildInterestImportPayload(state.review);
    if (!payload.topics && !payload.sources && payload.overrides.length === 0) return;
    const controller = new AbortController();
    state.applyController = controller;
    setBusy(true);
    host.status('Applying approved rows…');
    let queued = false;
    try {
        if (payload.topics || payload.sources) {
            const result = await importInterests(payload.topics, payload.sources, controller.signal);
            if (controller.signal.aborted || host.connected?.() === false) return;
            state.batchStatus = null;
            state.batchResults = null;
            state.queuedBatchId = result.batchId ?? null;
            queued = true;
            if (result.batchId) startPolling(host, state, result.batchId);
        }
        const overrides = await applyOverrides(payload.overrides, controller.signal);
        if (controller.signal.aborted || host.connected?.() === false) return;
        const overrideNote = overrides.added > 0 ? ` Added ${overrides.added} quarantine overrides.` : '';
        const failedNote = overrides.failed > 0 ? ` ${overrides.failed} overrides failed.` : '';
        state.applyController = null;
        setBusy(false);
        host.status(
            queued
                ? `Import queued for approved rows.${overrideNote}${failedNote}`
                : `Added ${overrides.added} quarantine overrides.${failedNote}`,
            overrides.failed > 0,
        );
    } catch (err) {
        if (host.connected?.() === false) return;
        const aborted = err instanceof Error && err.name === 'AbortError';
        const message = aborted ? 'Import cancelled.' : errorText(err, 'Import failed');
        state.applyController = null;
        setBusy(false);
        host.status(message, !aborted);
    } finally {
        if (state.applyController === controller) {
            state.applyController = null;
            setBusy(false);
        }
    }
}

interface OverrideImportResult {
    added: number;
    failed: number;
}

async function applyOverrides(
    overrides: Array<{ kind: 'topics' | 'sources'; label: string }>,
    signal: AbortSignal,
): Promise<OverrideImportResult> {
    const result: OverrideImportResult = { added: 0, failed: 0 };
    for (const row of overrides) {
        if (signal.aborted) break;
        const kind = row.kind === 'topics' ? 'TOPIC' : 'SOURCE';
        try {
            const id = await addInterest(kind, row.label);
            if (id) result.added += 1;
            else result.failed += 1;
        } catch {
            result.failed += 1;
        }
    }
    return result;
}

function startPolling(host: InterestImportHost, state: InterestImportState, batchId: string): void {
    if (state.pollTimer !== null) window.clearTimeout(state.pollTimer);
    state.pollTimer = null;
    state.pollDelay = INITIAL_POLL_DELAY_MS;
    watchVisibility(host, state, batchId);
    void pollOnce(host, state, batchId);
}

function watchVisibility(host: InterestImportHost, state: InterestImportState, batchId: string): void {
    if (state.visibilityHandler) return;
    state.visibilityHandler = () => {
        if (document.visibilityState === 'hidden') {
            if (state.pollTimer !== null) window.clearTimeout(state.pollTimer);
            state.pollTimer = null;
            return;
        }
        if (
            state.queuedBatchId === batchId &&
            state.batchStatus?.state !== 'done' &&
            state.batchStatus?.state !== 'stopped' &&
            state.pollTimer === null
        ) {
            startPolling(host, state, batchId);
        }
    };
    document.addEventListener('visibilitychange', state.visibilityHandler);
}

function stopPolling(state: InterestImportState): void {
    if (state.pollTimer !== null) window.clearTimeout(state.pollTimer);
    state.pollTimer = null;
    if (state.visibilityHandler) document.removeEventListener('visibilitychange', state.visibilityHandler);
    state.visibilityHandler = null;
}

async function pollOnce(host: InterestImportHost, state: InterestImportState, batchId: string): Promise<void> {
    state.pollTimer = null;
    try {
        const [status, results] = await Promise.all([fetchImportBatch(batchId), fetchImportBatchResults(batchId)]);
        if (host.connected?.() === false || state.queuedBatchId !== batchId) return;
        state.batchStatus = status;
        state.batchResults = results;
        if (status.state !== 'running') {
            state.queuedBatchId = null;
            stopPolling(state);
        }
        host.status(importBatchStatusText(status));
        if (status.state === 'running' && document.visibilityState !== 'hidden') {
            state.pollTimer = window.setTimeout(() => void pollOnce(host, state, batchId), state.pollDelay);
            state.pollDelay = Math.min(state.pollDelay * 2, MAX_POLL_DELAY_MS);
        }
    } catch (err) {
        if (host.connected?.() === false || state.queuedBatchId !== batchId) return;
        host.status(errorText(err, 'Import status failed'), true);
        if (state.queuedBatchId === batchId && document.visibilityState !== 'hidden') {
            state.pollTimer = window.setTimeout(() => void pollOnce(host, state, batchId), state.pollDelay);
            state.pollDelay = Math.min(state.pollDelay * 2, MAX_POLL_DELAY_MS);
        }
    }
}

async function cancelBatch(
    host: InterestImportHost,
    state: InterestImportState,
    status: ImportBatchStatus,
): Promise<void> {
    try {
        const ok = await cancelImportBatch(status.id);
        if (!ok || host.connected?.() === false) return;
        state.batchStatus = { ...status, state: 'stopped' };
        state.queuedBatchId = null;
        stopPolling(state);
        host.status('Import cancelled. Discovered candidates were kept.');
    } catch (err) {
        if (host.connected?.() !== false) host.status(errorText(err, 'Cancel failed'), true);
    }
}

async function cancelQueuedBatch(host: InterestImportHost, state: InterestImportState, batchId: string): Promise<void> {
    try {
        const ok = await cancelImportBatch(batchId);
        if (!ok || host.connected?.() === false) return;
        state.queuedBatchId = null;
        stopPolling(state);
        if (state.batchStatus) state.batchStatus = { ...state.batchStatus, state: 'stopped' };
        host.status('Import cancelled. Discovered candidates were kept.');
    } catch (err) {
        if (host.connected?.() !== false) host.status(errorText(err, 'Cancel failed'), true);
    }
}

function canCancelImport(state: InterestImportState): boolean {
    return (
        state.applyController !== null ||
        (state.queuedBatchId !== null && state.batchStatus === null) ||
        state.batchStatus?.state === 'running'
    );
}

function textarea(
    label: string,
    kind: 'topics' | 'sources',
    value: string,
    disabled: boolean,
    onInput: (value: string) => void,
): HTMLElement {
    const field = element('fieldset');
    field.appendChild(element('legend', undefined, label));
    const input = element('textarea');
    input.rows = INTEREST_INPUT_ROWS;
    input.value = value;
    input.disabled = disabled;
    input.placeholder = `${label} (one per line)`;
    input.setAttribute('aria-label', label);
    input.dataset[`interest${kind === 'topics' ? 'Topics' : 'Sources'}`] = '';
    input.addEventListener('input', () => onInput(input.value));
    field.appendChild(input);
    return field;
}

function fileInput(
    label: string,
    disabled: boolean,
    onText: (text: string) => void,
    host: InterestImportHost,
): HTMLElement {
    const wrap = element('label', 'interest-file');
    wrap.append(document.createTextNode(label));
    const input = element('input');
    input.type = 'file';
    input.accept = '.txt,text/plain';
    input.disabled = disabled;
    input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return;
        void file
            .text()
            .then((text) => {
                if (host.connected?.() !== false) onText(text);
            })
            .catch(() => undefined)
            .finally(() => {
                input.value = '';
            });
    });
    wrap.appendChild(input);
    return wrap;
}

interface ReviewFocus {
    filter: string | null;
    rowId: string | null;
    action: ReviewDisposition | null;
}

function captureReviewFocus(): ReviewFocus {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return { filter: null, rowId: null, action: null };
    const filter = active.dataset['reviewFilter'] ?? null;
    const row = active.closest<HTMLElement>('[data-review-id]');
    const action = (active.dataset['reviewAction'] as ReviewDisposition | undefined) ?? null;
    return { filter, rowId: row?.dataset['reviewId'] ?? null, action };
}

function restoreReviewFocus(root: HTMLElement, focus: ReviewFocus): void {
    if (focus.filter) {
        const filter = [...root.querySelectorAll<HTMLElement>('[data-review-filter]')].find(
            (node) => node.dataset['reviewFilter'] === focus.filter,
        );
        filter?.focus();
        return;
    }
    if (!focus.rowId || !focus.action) return;
    const row = [...root.querySelectorAll<HTMLElement>('[data-review-id]')].find(
        (node) => node.dataset['reviewId'] === focus.rowId,
    );
    const action = [...(row?.querySelectorAll<HTMLButtonElement>('[data-review-action]') ?? [])].find(
        (node) => node.dataset['reviewAction'] === focus.action,
    );
    action?.focus();
}

function errorText(err: unknown, fallback: string): string {
    return err instanceof Error ? err.message : fallback;
}
