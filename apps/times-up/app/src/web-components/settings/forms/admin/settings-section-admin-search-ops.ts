import { type AdminSearchOpsResult, sourcesApi } from '../../../../services/api';
import { HttpStatusError } from '../../../../services/api/api-client';
import { button, el, SettingsSectionBase, statusLine } from '../../dom';
import type { PanelHost } from '../../sections';

/** user-api answers 404 (not 403) for a non-admin caller; see AdminJobsHost. */
const HTTP_NOT_FOUND = 404;
const BYTES_PER_MB = 1_000_000;

/** Admin search-ops panel state (operator accounts only). */
export interface AdminSearchOpsUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    data: AdminSearchOpsResult | null;
}

export function freshAdminSearchOpsState(): AdminSearchOpsUiState {
    const state: AdminSearchOpsUiState = {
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

/** Element surface the admin search-ops loader needs. */
export interface AdminSearchOpsHost {
    searchOps: AdminSearchOpsUiState;
}

/** Kick the one-time search-ops probe (paint calls this before filtering sections). */
export function ensureSearchOpsProbed(host: AdminSearchOpsHost): void {
    if (host.searchOps.checked || host.searchOps.probing) return;
    host.searchOps = { ...host.searchOps, checked: true, probing: true };
    void loadAdminSearchOps(host);
}

/** Fetch search-ops data without touching status text. Returns an error message on failure. */
async function reloadSearchOpsData(host: AdminSearchOpsHost): Promise<string | null> {
    try {
        host.searchOps.data = await sourcesApi.adminSearchOps();
        host.searchOps.checked = true;
        host.searchOps.isAdmin = true;
        return null;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === HTTP_NOT_FOUND) {
            host.searchOps.checked = true;
            host.searchOps.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load search ops';
    }
}

/** Load the operator search/index status (404 for non-admins). */
export async function loadAdminSearchOps(host: AdminSearchOpsHost): Promise<void> {
    host.searchOps = { ...host.searchOps, busy: true };
    const error = await reloadSearchOpsData(host);
    if (error === null) {
        if (host.searchOps.isAdmin) {
            host.searchOps.status = 'Search ops loaded.';
            host.searchOps.statusError = false;
        }
    } else {
        host.searchOps.status = error;
        host.searchOps.statusError = true;
    }
    host.searchOps = { ...host.searchOps, busy: false, probing: false };
}

function mb(bytes: number): string {
    return (bytes / BYTES_PER_MB).toFixed(1) + ' MB';
}

function sizesBlock(data: AdminSearchOpsResult): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Index and table sizes'));
    const line =
        'Database ' +
        mb(data.databaseBytes) +
        ' (pressure at ' +
        mb(data.dbTriggerBytes) +
        ') · articles ' +
        mb(data.articlesBytes) +
        ' · article_bodies ' +
        mb(data.articleBodiesBytes) +
        ' · article_state ' +
        mb(data.articleStateBytes) +
        ' · trigram index ' +
        mb(data.searchTrgmIndexBytes) +
        ' · ' +
        data.articleCount +
        ' articles';
    block.appendChild(el('p', undefined, line));
    return block;
}

function tripText(tripped: boolean | null): string {
    if (tripped === null) return 'not measured';
    return tripped ? 'TRIPPED' : 'ok';
}

function triggersBlock(data: AdminSearchOpsResult): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'DB_SCALE_PLAN triggers'));
    for (const trigger of data.triggers) {
        const row = el('p');
        row.textContent =
            trigger.name +
            ': ' +
            trigger.reading +
            ' (threshold ' +
            trigger.threshold +
            ') · ' +
            tripText(trigger.tripped);
        block.appendChild(row);
    }
    return block;
}

function usageBlock(data: AdminSearchOpsResult): HTMLElement {
    const usage = data.search;
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Search usage (aggregates, no query text)'));
    const buckets = usage.latencyBuckets.map((b) => b.label + ' ' + b.count).join(' · ');
    const line =
        usage.searchCount +
        ' searches in ' +
        usage.windowDays +
        ' days · p95 ' +
        (usage.p95Bucket ?? 'not measured') +
        ' · window-cap hits ' +
        usage.windowHits +
        ' · plain ' +
        usage.plainCount +
        ' · operator ' +
        usage.operatorCount +
        ' · latency ' +
        buckets;
    block.appendChild(el('p', undefined, line));
    return block;
}

function runbookBlock(): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Reindex runbook (manual, this panel never runs it)'));
    const steps = [
        'Drain first: run the admin storage offload/purge steps above until cold bodies are out of Postgres.',
        'REINDEX INDEX CONCURRENTLY idx_articles_search_trgm;',
        'VACUUM (FULL) article_bodies, then VACUUM (FULL) articles, in a window that can take the API down.',
        'Do not schedule VACUUM FULL on its own.',
    ];
    const list = el('ol');
    for (const step of steps) list.appendChild(el('li', undefined, step));
    block.appendChild(list);
    return block;
}

function searchOpsForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-search-ops-form');
    const label = el('p');
    label.textContent =
        'Search index health and DB_SCALE_PLAN trigger readings. Sizes and aggregate counters only — read-only.';
    wrap.appendChild(label);
    const load = button('btn', 'Load search ops', () => host.loadAdminSearchOps());
    load.disabled = host.searchOps.busy;
    wrap.appendChild(load);
    const data = host.searchOps.data;
    if (data !== null) {
        wrap.appendChild(sizesBlock(data));
        wrap.appendChild(triggersBlock(data));
        wrap.appendChild(usageBlock(data));
    }
    wrap.appendChild(runbookBlock());
    if (host.searchOps.status) wrap.appendChild(statusLine(host.searchOps.status, host.searchOps.statusError));
    return wrap;
}

/** Admin search-ops section: operator-only search/index status. */
export class AdminSearchOpsSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin search ops';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.searchOps.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [searchOpsForm(host)];
    }
}
