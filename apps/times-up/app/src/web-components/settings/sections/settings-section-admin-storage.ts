import { sourcesApi, type AdminStorageResult } from '../../../services/api';
import { button, el, statusLine } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

/** Admin storage panel state (operator accounts only). */
export interface AdminStorageUiState {
    checked: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    data: AdminStorageResult | null;
    pruneResults: Record<string, string>;
}

export function freshAdminStorageState(): AdminStorageUiState {
    const state: AdminStorageUiState = {
        checked: false,
        isAdmin: false,
        busy: false,
        status: '',
        statusError: false,
        data: null,
        pruneResults: {},
    };
    return state;
}

/** Element surface the admin storage loader needs. */
export interface AdminStorageHost {
    admin: AdminStorageUiState;
}

/** Kick the one-time admin probe (paint calls this before filtering sections). */
export function ensureAdminProbed(host: AdminStorageHost): void {
    if (host.admin.checked) return;
    host.admin.checked = true;
    void loadAdminStorage(host);
}

/** Load the operator storage dashboard (404 for non-admins). */
export async function loadAdminStorage(host: AdminStorageHost): Promise<void> {
    host.admin = { ...host.admin, busy: true };
    try {
        host.admin.data = await sourcesApi.adminStorageStatus();
        host.admin.checked = true;
        host.admin.isAdmin = true;
        host.admin.status = 'Storage status loaded.';
        host.admin.statusError = false;
    } catch (err) {
        host.admin.checked = true;
        host.admin.data = null;
        host.admin.status = err instanceof Error ? err.message : 'Could not load storage status';
        host.admin.statusError = true;
    } finally {
        host.admin = { ...host.admin, busy: false };
    }
}

const PRUNE_ACTIONS: Array<[string, string]> = [
    ['bodies', 'Purge cold bodies'],
    ['offload', 'Offload bodies'],
    ['excerpts', 'Offload excerpts'],
    ['usage', 'Prune usage counters'],
    ['retention', 'Sweep feed overflow'],
    ['orphans', 'Delete orphan objects'],
];

/** Dry-run one prune action and show its candidate count. */
export async function previewPruneAction(host: AdminStorageHost, action: string): Promise<void> {
    host.admin = { ...host.admin, busy: true };
    try {
        const preview = await sourcesApi.adminPrunePreview(action);
        const note = preview.candidates + ' candidate(s)' + (preview.truncated ? ' (page capped)' : '');
        host.admin.pruneResults = { ...host.admin.pruneResults, [action]: note };
    } catch (err) {
        host.admin.pruneResults = {
            ...host.admin.pruneResults,
            [action]: err instanceof Error ? err.message : 'preview failed',
        };
    } finally {
        host.admin = { ...host.admin, busy: false };
    }
}

/** Apply one prune action after an explicit confirm. */
export async function applyPruneAction(host: AdminStorageHost, action: string): Promise<void> {
    if (!window.confirm('Apply ' + action + ' now? This cannot be undone.')) return;
    host.admin = { ...host.admin, busy: true };
    try {
        const applied = await sourcesApi.adminPruneApply(action);
        host.admin.pruneResults = { ...host.admin.pruneResults, [action]: 'applied ' + applied.applied };
        // The apply already happened and is audit-logged; a failed status
        // refresh must not re-report it as a failure the operator retries.
        try {
            host.admin.data = await sourcesApi.adminStorageStatus();
        } catch {
            // Keep the applied result; the next manual refresh picks up counts.
        }
    } catch (err) {
        host.admin.pruneResults = {
            ...host.admin.pruneResults,
            [action]: err instanceof Error ? err.message : 'apply failed',
        };
    } finally {
        host.admin = { ...host.admin, busy: false };
    }
}

const BYTES_PER_MB = 1_000_000;

function mb(bytes: number): string {
    return (bytes / BYTES_PER_MB).toFixed(1) + ' MB';
}

function storageLines(data: AdminStorageResult): string[] {
    const lines: string[] = [
        'Database: ' + mb(data.databaseBytes) + ' (trigger ' + mb(data.dbTriggerBytes) + ')',
        'Pressure triggered: ' + (data.pressureTriggered ? 'yes' : 'no'),
        'Backup: ' + data.backupMinutes + ' min (trigger ' + data.backupTriggerMinutes + ' min)',
        'Object store: ' +
            (data.objectStoreEnabled ? 'on' : 'off') +
            ', offload: ' +
            (data.offloadEnabled ? 'on' : 'off'),
        'Purge: ' + (data.purgeEnabled ? 'after ' + data.purgeAfterDays + ' days' : 'off'),
        'Articles: ' +
            data.articles +
            ' · bodies in DB: ' +
            data.bodiesInDb +
            ' · excerpts offloaded: ' +
            data.excerptsOffloaded,
        'Per-feed article cap: ' + data.articlesPerFeedCap,
    ];
    return lines;
}

/** Manual steps from DB_SCALE_PLAN.md: shown for copy/paste, never executed here. */
export const RUNBOOK_STEPS: Array<{ label: string; command: string }> = [
    {
        label: 'Drain first: the previews above should read 0 candidates',
        command: 'REINDEX INDEX CONCURRENTLY idx_articles_search_trgm;',
    },
    { label: 'Then reclaim body storage', command: 'VACUUM (FULL) article_bodies;' },
    {
        label: 'Then reclaim article storage (can take the API down; use a window)',
        command: 'VACUUM (FULL) articles;',
    },
];

/**
 * Runbook checklist panel (Q3 remainder): the manual reclamation commands
 * from DB_SCALE_PLAN.md with copy buttons. Read-only by design — VACUUM
 * FULL and REINDEX stay operator-run steps, never screen actions.
 */
export function runbookPanel(): HTMLElement {
    const wrap = el('div', 'admin-runbook');
    const note = el('p');
    note.textContent =
        'Manual reclamation stays a runbook step: this screen never runs them. ' +
        'Run in psql during a maintenance window, after the drain previews read 0. ' +
        'Do not schedule VACUUM FULL on its own.';
    wrap.appendChild(note);
    for (const step of RUNBOOK_STEPS) {
        const row = el('div');
        const code = el('code', undefined, step.command);
        const copy = button('btn', 'Copy', () => {
            void navigator.clipboard?.writeText(step.command).catch(() => {});
        });
        row.append(el('span', undefined, step.label), code, copy);
        wrap.appendChild(row);
    }
    return wrap;
}

function adminStorageForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-storage-form');
    const label = el('p');
    label.textContent = 'Operator storage status. Counts only; individual articles are never shown here.';
    wrap.appendChild(label);
    const load = button('btn', 'Load storage status', () => void host.loadAdminStorage());
    load.disabled = host.admin.busy;
    wrap.appendChild(load);
    if (host.admin.data) {
        const list = el('ul', 'audit-list');
        for (const line of storageLines(host.admin.data)) list.appendChild(el('li', undefined, line));
        wrap.appendChild(list);
    }
    for (const [action, title] of PRUNE_ACTIONS) {
        const row = el('div');
        const name = el('span', undefined, title);
        const preview = button('btn', 'Preview', () => void previewPruneAction(host, action));
        preview.disabled = host.admin.busy;
        const apply = button('btn', 'Apply', () => void applyPruneAction(host, action));
        apply.disabled = host.admin.busy;
        row.append(name, preview, apply);
        const result = host.admin.pruneResults[action];
        if (result) row.appendChild(el('span', undefined, result));
        wrap.appendChild(row);
    }
    if (host.admin.status) wrap.appendChild(statusLine(host.admin.status, host.admin.statusError));
    wrap.appendChild(runbookPanel());
    return wrap;
}

/** Admin storage section: operator-only pressure and tier counts. */
export class AdminStorageSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin storage';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.admin.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [adminStorageForm(host)];
    }
}
