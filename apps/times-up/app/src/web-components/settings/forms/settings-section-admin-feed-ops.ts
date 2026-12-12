import {
    sourcesApi,
    type AdminBulkRemovePreview,
    type AdminFeedOpsRow,
    type AdminFeedSummary,
} from '../../../services/api';
import { HttpStatusError } from '../../../services/api/api-client';
import { button, checkboxField, el, statusLine } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

/** Admin feed-ops panel state (operator accounts only). */
export interface AdminFeedOpsUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    summary: AdminFeedSummary | null;
    rows: AdminFeedOpsRow[];
    selected: Record<string, boolean>;
    bulkPreview: AdminBulkRemovePreview | null;
    bulkIds: string[];
}

export function freshAdminFeedOpsState(): AdminFeedOpsUiState {
    const state: AdminFeedOpsUiState = {
        checked: false,
        probing: false,
        isAdmin: false,
        busy: false,
        status: '',
        statusError: false,
        summary: null,
        rows: [],
        selected: {},
        bulkPreview: null,
        bulkIds: [],
    };
    return state;
}

/** Element surface the admin feed-ops loader needs. */
export interface AdminFeedOpsHost {
    feedOps: AdminFeedOpsUiState;
}

/** Kick the one-time feed-ops probe (paint calls this before filtering sections). */
export function ensureFeedOpsProbed(host: AdminFeedOpsHost): void {
    if (host.feedOps.checked || host.feedOps.probing) return;
    host.feedOps = { ...host.feedOps, checked: true, probing: true };
    void loadAdminFeedOps(host);
}

/** Fetch summary + stalest rows without touching status text. Returns an error message on failure. */
async function reloadFeedOpsData(host: AdminFeedOpsHost): Promise<string | null> {
    try {
        const summary = await sourcesApi.adminFeedSummary();
        host.feedOps.summary = summary;
        host.feedOps.rows = summary.stalest;
        host.feedOps.isAdmin = true;
        return null;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === NOT_FOUND_STATUS) {
            host.feedOps.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load feed ops';
    }
}

/** Load the operator feed-pool summary (404 for non-admins). */
export async function loadAdminFeedOps(host: AdminFeedOpsHost): Promise<void> {
    host.feedOps = { ...host.feedOps, busy: true };
    const error = await reloadFeedOpsData(host);
    if (error === null) {
        if (host.feedOps.isAdmin) {
            host.feedOps.status = 'Feed ops loaded.';
            host.feedOps.statusError = false;
        }
    } else {
        host.feedOps.status = error;
        host.feedOps.statusError = true;
    }
    host.feedOps = { ...host.feedOps, busy: false, probing: false };
}

async function runFeedAction(
    host: AdminFeedOpsHost,
    action: () => Promise<unknown>,
    doneMessage: string,
): Promise<void> {
    host.feedOps = { ...host.feedOps, busy: true };
    try {
        await action();
        host.feedOps.status = doneMessage;
        host.feedOps.statusError = false;
        const reloadError = await reloadFeedOpsData(host);
        if (reloadError !== null) {
            host.feedOps.status = doneMessage + ' List refresh failed: ' + reloadError;
            host.feedOps.statusError = true;
        }
    } catch (err) {
        host.feedOps.status = err instanceof Error ? err.message : 'Feed action failed';
        host.feedOps.statusError = true;
    } finally {
        host.feedOps = { ...host.feedOps, busy: false };
    }
}

/** Pause or resume polling for one feed (audited server-side). */
export function setFeedPaused(host: AdminFeedOpsHost, feedId: string, paused: boolean): Promise<void> {
    const call = paused ? () => sourcesApi.adminFeedPause(feedId) : () => sourcesApi.adminFeedResume(feedId);
    return runFeedAction(host, call, (paused ? 'Paused ' : 'Resumed ') + feedId + '.');
}

/** Force one conditional refetch of a feed through the poller queue (audited). */
export function refetchFeed(host: AdminFeedOpsHost, feedId: string): Promise<void> {
    return runFeedAction(host, () => sourcesApi.adminFeedRefetch(feedId), 'Refetch queued for feed ' + feedId + '.');
}

/** Accept a detected moved URL, rewriting the feed to its new home (audited). */
export function acceptFeedMoved(host: AdminFeedOpsHost, feedId: string): Promise<void> {
    return runFeedAction(
        host,
        () => sourcesApi.adminFeedMovedAccept(feedId),
        'Accepted moved URL for feed ' + feedId + '.',
    );
}

/** Skip a detected moved URL, keeping the current feed URL (audited). */
export function skipFeedMoved(host: AdminFeedOpsHost, feedId: string): Promise<void> {
    return runFeedAction(
        host,
        () => sourcesApi.adminFeedMovedSkip(feedId),
        'Skipped moved URL for feed ' + feedId + '.',
    );
}

/** Dry-run a bulk removal over the checked feeds; stages the confirm token. */
export async function previewFeedBulkRemove(host: AdminFeedOpsHost): Promise<void> {
    const ids = Object.keys(host.feedOps.selected).filter((id) => host.feedOps.selected[id]);
    if (ids.length === 0) {
        // Clear any stale staged preview so it cannot be applied against a
        // selection the operator has since emptied.
        host.feedOps.bulkPreview = null;
        host.feedOps.bulkIds = [];
        host.feedOps.status = 'Select at least one feed first.';
        host.feedOps.statusError = true;
        return;
    }
    host.feedOps = { ...host.feedOps, busy: true };
    try {
        const preview = await sourcesApi.adminFeedsBulkPreview(ids);
        host.feedOps.bulkPreview = preview;
        host.feedOps.bulkIds = ids;
        host.feedOps.status =
            'Bulk remove preview: ' +
            preview.feedCount +
            ' feed(s), ' +
            preview.subscriptionCount +
            ' subscription(s), ' +
            preview.articleCount +
            ' article(s). Confirm to apply.';
        host.feedOps.statusError = false;
    } catch (err) {
        host.feedOps.status = err instanceof Error ? err.message : 'Preview failed';
        host.feedOps.statusError = true;
    } finally {
        host.feedOps = { ...host.feedOps, busy: false };
    }
}

/** Apply the staged bulk removal after an explicit confirm (audited server-side). */
export async function applyFeedBulkRemove(host: AdminFeedOpsHost): Promise<void> {
    const preview = host.feedOps.bulkPreview;
    if (!preview) return;
    if (!window.confirm('Remove ' + preview.feedCount + ' feed(s) permanently? This cannot be undone.')) return;
    const ids = host.feedOps.bulkIds;
    const token = preview.confirmToken;
    host.feedOps = { ...host.feedOps, busy: true, bulkPreview: null };
    try {
        await sourcesApi.adminFeedsBulkApply(ids, token);
        host.feedOps.status = 'Removed ' + preview.feedCount + ' feed(s).';
        host.feedOps.statusError = false;
        host.feedOps.selected = {};
        const reloadError = await reloadFeedOpsData(host);
        if (reloadError !== null) {
            host.feedOps.status = 'Removed ' + preview.feedCount + ' feed(s). List refresh failed: ' + reloadError;
            host.feedOps.statusError = true;
        }
    } catch (err) {
        host.feedOps.status = err instanceof Error ? err.message : 'Bulk removal failed';
        host.feedOps.statusError = true;
    } finally {
        host.feedOps = { ...host.feedOps, busy: false };
    }
}

const NOT_FOUND_STATUS = 404;

function stateText(row: AdminFeedOpsRow): string {
    if (row.movedToUrlPresent) return 'Moved URL';
    if (row.paused) return 'Paused';
    if (row.consecutiveFailures > 0) return 'Failing (' + row.consecutiveFailures + 'x)';
    return 'OK';
}

function lastRunText(row: AdminFeedOpsRow): string {
    if (row.lastFetchedAt === null) return 'never';
    return new Date(row.lastFetchedAt).toLocaleString();
}

function feedOpsForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-feed-ops-form');
    const label = el('p');
    label.textContent = 'Feed-pool operations. Hosts and counts only; feed URLs and credentials are never shown here.';
    wrap.appendChild(label);
    const summary = host.feedOps.summary;
    if (summary) {
        const line = el('p');
        line.textContent =
            summary.totalFeeds +
            ' feeds · ' +
            summary.pausedCount +
            ' paused · ' +
            summary.failingCount +
            ' failing · ' +
            summary.movedCount +
            ' moved';
        wrap.appendChild(line);
    }
    const load = button('btn', 'Load feed ops', () => host.loadAdminFeedOps());
    load.disabled = host.feedOps.busy;
    wrap.appendChild(load);
    for (const row of host.feedOps.rows) {
        wrap.appendChild(feedOpsRow(host, row));
    }
    const bulkRow = el('div');
    const preview = button('btn', 'Preview bulk remove', () => host.previewFeedBulkRemove());
    preview.disabled = host.feedOps.busy;
    bulkRow.appendChild(preview);
    if (host.feedOps.bulkPreview) {
        const apply = button('btn', 'Apply bulk remove', () => host.applyFeedBulkRemove());
        apply.disabled = host.feedOps.busy;
        bulkRow.appendChild(apply);
    }
    wrap.appendChild(bulkRow);
    if (host.feedOps.status) wrap.appendChild(statusLine(host.feedOps.status, host.feedOps.statusError));
    return wrap;
}

function feedOpsRow(host: PanelHost, row: AdminFeedOpsRow): HTMLElement {
    const wrap = el('div');
    const select = checkboxField('Select ' + row.title, host.feedOps.selected[row.feedId] === true, (checked) => {
        host.feedOps.selected = { ...host.feedOps.selected, [row.feedId]: checked };
    });
    const heading = el('span', undefined, row.title + ' (' + row.host + ')');
    const state = el(
        'span',
        undefined,
        stateText(row) +
            ' · last fetched ' +
            lastRunText(row) +
            ' · ' +
            row.articleCount +
            ' articles' +
            (row.hasEtag || row.hasLastModified ? ' · validators present' : ''),
    );
    wrap.append(select, heading, state);
    if (row.lastError) wrap.appendChild(el('span', undefined, row.lastError));
    const toggle = button('btn', row.paused ? 'Resume' : 'Pause', () => host.setFeedPaused(row.feedId, !row.paused));
    toggle.disabled = host.feedOps.busy;
    const refetch = button('btn', 'Refetch', () => host.refetchFeed(row.feedId));
    refetch.disabled = host.feedOps.busy;
    wrap.append(toggle, refetch);
    if (row.movedToUrlPresent) {
        const accept = button('btn', 'Accept moved URL', () => host.acceptFeedMoved(row.feedId));
        accept.disabled = host.feedOps.busy;
        const skip = button('btn', 'Skip moved URL', () => host.skipFeedMoved(row.feedId));
        skip.disabled = host.feedOps.busy;
        wrap.append(accept, skip);
    }
    return wrap;
}

/** Admin feed ops section: operator-only feed-pool status and actions. */
export class AdminFeedOpsSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin feed ops';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.feedOps.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [feedOpsForm(host)];
    }
}
