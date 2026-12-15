import { sourcesApi, type AdminImportBatchRow, type AdminInterestOpsResult } from '../../../services/api';
import { HttpStatusError } from '../../../services/api/api-client';
import { button, el, statusLine } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

/** user-api answers 404 (not 403) for a non-admin caller; see AdminJobsHost. */
const HTTP_NOT_FOUND = 404;

/** Admin interest-ops panel state (operator accounts only). */
export interface AdminInterestOpsUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    data: AdminInterestOpsResult | null;
}

export function freshAdminInterestOpsState(): AdminInterestOpsUiState {
    const state: AdminInterestOpsUiState = {
        checked: false,
        probing: false,
        isAdmin: false,
        busy: false,
        status: '',
        statusError: false,
        data: null,
    };
    return state;
}

/** Element surface the admin interest-ops loader needs. */
export interface AdminInterestOpsHost {
    interestOps: AdminInterestOpsUiState;
}

/** Kick the one-time interest-ops probe (paint calls this before filtering sections). */
export function ensureInterestOpsProbed(host: AdminInterestOpsHost): void {
    if (host.interestOps.checked || host.interestOps.probing) return;
    host.interestOps = { ...host.interestOps, checked: true, probing: true };
    void loadAdminInterestOps(host);
}

/** Fetch interest-ops data without touching status text. Returns an error message on failure. */
async function reloadInterestOpsData(host: AdminInterestOpsHost): Promise<string | null> {
    try {
        host.interestOps.data = await sourcesApi.adminInterestOps();
        host.interestOps.checked = true;
        host.interestOps.isAdmin = true;
        return null;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === HTTP_NOT_FOUND) {
            host.interestOps.checked = true;
            host.interestOps.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load interest ops';
    }
}

/** Load the operator interest-graph surface (404 for non-admins). */
export async function loadAdminInterestOps(host: AdminInterestOpsHost): Promise<void> {
    host.interestOps = { ...host.interestOps, busy: true };
    const error = await reloadInterestOpsData(host);
    if (error === null) {
        if (host.interestOps.isAdmin) {
            host.interestOps.status = 'Interest ops loaded.';
            host.interestOps.statusError = false;
        }
    } else {
        host.interestOps.status = error;
        host.interestOps.statusError = true;
    }
    host.interestOps = { ...host.interestOps, busy: false, probing: false };
}

async function runInterestAction(
    host: AdminInterestOpsHost,
    action: () => Promise<unknown>,
    doneMessage: string,
): Promise<void> {
    host.interestOps = { ...host.interestOps, busy: true };
    try {
        await action();
        host.interestOps.status = doneMessage;
        host.interestOps.statusError = false;
        const reloadError = await reloadInterestOpsData(host);
        if (reloadError !== null) {
            host.interestOps.status = doneMessage + ' List refresh failed: ' + reloadError;
            host.interestOps.statusError = true;
        }
    } catch (err) {
        host.interestOps.status = err instanceof Error ? err.message : 'Interest action failed';
        host.interestOps.statusError = true;
    } finally {
        host.interestOps = { ...host.interestOps, busy: false };
    }
}

/** Pause or resume one import batch (audited server-side). */
export function setInterestBatchPaused(host: AdminInterestOpsHost, batchId: string, paused: boolean): Promise<void> {
    const call = paused
        ? () => sourcesApi.adminInterestBatchPause(batchId)
        : () => sourcesApi.adminInterestBatchResume(batchId);
    const verb = paused ? 'Paused ' : 'Resumed ';
    return runInterestAction(host, call, verb + 'import ' + batchId + '.');
}

/** Dry-run then confirm-cancel one import batch (audited server-side). */
export async function cancelInterestBatch(host: AdminInterestOpsHost, batchId: string): Promise<void> {
    host.interestOps = { ...host.interestOps, busy: true };
    try {
        const preview = await sourcesApi.adminInterestBatchCancelPreview(batchId);
        const proceed = window.confirm('Cancel import ' + batchId + ' with ' + preview.pending + ' pending rows?');
        if (!proceed) {
            host.interestOps.status = 'Cancel left unchanged.';
            host.interestOps.statusError = false;
            return;
        }
        await sourcesApi.adminInterestBatchCancel(batchId, preview.confirmToken);
        host.interestOps.status = 'Cancelled import ' + batchId + ' (' + preview.pending + ' pending).';
        host.interestOps.statusError = false;
        await reloadInterestOpsData(host);
    } catch (err) {
        host.interestOps.status = err instanceof Error ? err.message : 'Cancel failed';
        host.interestOps.statusError = true;
    } finally {
        host.interestOps = { ...host.interestOps, busy: false };
    }
}

/** Pause or resume the source resolver queue (audited server-side). */
export function setInterestResolverPaused(host: AdminInterestOpsHost, paused: boolean): Promise<void> {
    const call = paused
        ? () => sourcesApi.adminInterestResolverPause()
        : () => sourcesApi.adminInterestResolverResume();
    return runInterestAction(host, call, paused ? 'Paused resolver.' : 'Resumed resolver.');
}

/** Rebuild the promotion lane now and republish its snapshot to Silo (audited). */
export async function rebuildInterestPromotion(host: AdminInterestOpsHost): Promise<void> {
    if (!window.confirm('Rebuild the promotion lane and republish to Silo?')) return;
    host.interestOps = { ...host.interestOps, busy: true };
    try {
        const promotion = await sourcesApi.adminInterestPromotionRebuild();
        host.interestOps.status = 'Promotion lane rebuilt (' + promotion.rowCount + ' rows).';
        host.interestOps.statusError = false;
        await reloadInterestOpsData(host);
    } catch (err) {
        host.interestOps.status = err instanceof Error ? err.message : 'Promotion rebuild failed';
        host.interestOps.statusError = true;
    } finally {
        host.interestOps = { ...host.interestOps, busy: false };
    }
}

function whenText(atMs: number | null): string {
    return atMs === null ? 'never' : new Date(atMs).toLocaleString();
}

function batchText(batch: AdminImportBatchRow): string {
    const counts =
        'parsed ' +
        batch.parsed +
        ' · resolved ' +
        batch.resolved +
        ' · discovered ' +
        batch.discovered +
        ' · failed ' +
        batch.failed +
        ' · pending ' +
        batch.pending;
    const offsets = 'offsets topics ' + batch.topicOffset + ' / sources ' + batch.sourceOffset;
    return batch.state + ' · ' + counts + ' · ' + offsets + ' · updated ' + whenText(batch.updatedAt);
}

function interestOpsForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-interest-ops-form');
    const label = el('p');
    label.textContent =
        'Interest graph operations. Your import batches, the resolver queue (counts only),' +
        ' and the promotion lane published to Silo for other apps.';
    wrap.appendChild(label);
    const load = button('btn', 'Load interest ops', () => host.loadAdminInterestOps());
    load.disabled = host.interestOps.busy;
    wrap.appendChild(load);
    const data = host.interestOps.data;
    if (data !== null) {
        wrap.appendChild(batchesBlock(host, data));
        wrap.appendChild(resolverBlock(host, data));
        wrap.appendChild(promotionBlock(host, data));
        wrap.appendChild(budgetsBlock(data));
    }
    if (host.interestOps.status) wrap.appendChild(statusLine(host.interestOps.status, host.interestOps.statusError));
    return wrap;
}

function batchesBlock(host: PanelHost, data: AdminInterestOpsResult): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Import batches'));
    if (data.batches.length === 0) block.appendChild(el('p', undefined, 'No import batches yet.'));
    for (const batch of data.batches) {
        const row = el('div');
        row.append(
            el('span', undefined, 'Import ' + batch.fingerprintPrefix + '…'),
            el('span', undefined, batchText(batch)),
        );
        if (batch.state === 'running' || batch.state === 'paused') {
            const paused = batch.state === 'paused';
            const toggle = button('btn', paused ? 'Resume' : 'Pause', () =>
                host.setInterestBatchPaused(batch.id, !paused),
            );
            toggle.disabled = host.interestOps.busy;
            row.appendChild(toggle);
            const cancel = button('btn', 'Cancel import', () => host.cancelInterestBatch(batch.id));
            cancel.disabled = host.interestOps.busy;
            row.appendChild(cancel);
        }
        block.appendChild(row);
    }
    return block;
}

function resolverBlock(host: PanelHost, data: AdminInterestOpsResult): HTMLElement {
    const resolver = data.resolver;
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Resolver queue'));
    const state = resolver.paused ? 'Paused' : resolver.running ? 'Running' : 'Idle';
    const line =
        state +
        ' · ' +
        resolver.pendingSources +
        ' pending sources · cache ' +
        resolver.cacheTotal +
        ' (' +
        resolver.cacheWithHost +
        ' with host, ' +
        resolver.cacheWithFeeds +
        ' with feeds,' +
        ' ' +
        resolver.cacheDueRetries +
        ' due retries) · batch ' +
        resolver.batchSize +
        ' · min delay ' +
        resolver.minDelayMs +
        ' ms · hourly limit ' +
        resolver.hourlyLimit +
        ' · last run ' +
        whenText(resolver.lastFinishedAt) +
        (resolver.lastDurationMs === null ? '' : ' · ' + resolver.lastDurationMs + ' ms');
    const row = el('div');
    row.appendChild(el('span', undefined, line));
    if (resolver.lastError) row.appendChild(el('span', undefined, resolver.lastError));
    const toggle = button('btn', resolver.paused ? 'Resume resolver' : 'Pause resolver', () =>
        host.setInterestResolverPaused(!resolver.paused),
    );
    toggle.disabled = host.interestOps.busy || !data.budgets.resolutionEnabled;
    row.appendChild(toggle);
    block.appendChild(row);
    return block;
}

function promotionBlock(host: PanelHost, data: AdminInterestOpsResult): HTMLElement {
    const promotion = data.promotion;
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Promotion lane (published to Silo)'));
    const reasons = Object.entries(promotion.reasonCounts)
        .map(([kind, count]) => kind + ' ' + count)
        .join(' · ');
    const publishState =
        promotion.lastPublishAt === null
            ? 'never published'
            : 'published ' +
              whenText(promotion.lastPublishAt) +
              (promotion.lastPublishOk ? ' (ok)' : ' (failed: ' + (promotion.lastPublishError ?? 'unknown') + ')');
    const line =
        promotion.rowCount +
        ' rows · built ' +
        whenText(promotion.cachedBuiltAt) +
        (reasons === '' ? '' : ' · ' + reasons) +
        ' · ' +
        publishState;
    const row = el('div');
    row.appendChild(el('span', undefined, line));
    const rebuild = button('btn', 'Rebuild promotion lane', () => host.rebuildInterestPromotion());
    rebuild.disabled = host.interestOps.busy || !promotion.enabled;
    row.appendChild(rebuild);
    block.appendChild(row);
    return block;
}

function budgetsBlock(data: AdminInterestOpsResult): HTMLElement {
    const budgets = data.budgets;
    const onOff = (on: boolean): string => (on ? 'on' : 'off');
    const line =
        'Imports ' +
        onOff(budgets.importEnabled) +
        ' (' +
        budgets.importsToday +
        ' today, max ' +
        budgets.maxImportsPerDay +
        '/day) · resolution ' +
        onOff(budgets.resolutionEnabled) +
        ' · sensors ' +
        onOff(budgets.sensorsEnabled) +
        ' · promotion ' +
        onOff(budgets.promotionEnabled) +
        ' · decay ' +
        onOff(budgets.decayEnabled) +
        ' · importance max ' +
        budgets.maxImportanceCallsPerDay +
        '/day';
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Budgets (read-only here)'));
    block.appendChild(el('p', undefined, line + '. Editing lives in server config (Q11).'));
    return block;
}

/** Admin interest-ops section: operator-only interest-graph operations. */
export class AdminInterestOpsSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin interest ops';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.interestOps.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [interestOpsForm(host)];
    }
}
