import {
    sourcesApi,
    type AdminBackupObservation,
    type AdminBackupResult,
    type AdminDrillRun,
} from '../../../services/api';
import { HttpStatusError } from '../../../services/api/api-client';
import { button, checkboxField, el, statusLine } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

const NOT_FOUND_STATUS = 404;

/** Admin backup panel state (operator accounts only). */
export interface AdminBackupUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    data: AdminBackupResult | null;
    checklistDone: Record<string, boolean>;
}

export function freshAdminBackupState(): AdminBackupUiState {
    const state: AdminBackupUiState = {
        checked: false,
        probing: false,
        isAdmin: false,
        busy: false,
        status: '',
        statusError: false,
        data: null,
        checklistDone: {},
    };
    return state;
}

/** Element surface the admin backup loader needs. */
export interface AdminBackupHost {
    backup: AdminBackupUiState;
}

/** Kick the one-time backup probe (paint calls this before filtering sections). */
export function ensureBackupProbed(host: AdminBackupHost): void {
    if (host.backup.checked || host.backup.probing) return;
    host.backup = { ...host.backup, checked: true, probing: true };
    void loadAdminBackup(host);
}

/** Fetch backup status without touching status text. Returns an error message on failure. */
async function reloadBackupData(host: AdminBackupHost): Promise<string | null> {
    try {
        host.backup.data = await sourcesApi.adminBackup();
        host.backup.isAdmin = true;
        return null;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === NOT_FOUND_STATUS) {
            host.backup.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load backup status';
    }
}

/** Load the operator backup panel (404 for non-admins). */
export async function loadAdminBackup(host: AdminBackupHost): Promise<void> {
    host.backup = { ...host.backup, busy: true };
    const error = await reloadBackupData(host);
    if (error === null) {
        if (host.backup.isAdmin) {
            host.backup.status = 'Backup status loaded.';
            host.backup.statusError = false;
        }
    } else {
        host.backup.status = error;
        host.backup.statusError = true;
    }
    host.backup = { ...host.backup, busy: false, probing: false };
}

async function runBackupAction(
    host: AdminBackupHost,
    action: () => Promise<unknown>,
    doneMessage: string,
): Promise<void> {
    host.backup = { ...host.backup, busy: true };
    try {
        await action();
        host.backup.status = doneMessage;
        host.backup.statusError = false;
        const reloadError = await reloadBackupData(host);
        if (reloadError !== null) {
            host.backup.status = doneMessage + ' List refresh failed: ' + reloadError;
            host.backup.statusError = true;
        }
    } catch (err) {
        host.backup.status = err instanceof Error ? err.message : 'Backup action failed';
        host.backup.statusError = true;
    } finally {
        host.backup = { ...host.backup, busy: false };
    }
}

/** Record an operator-attested backup observation (audited with before/after). */
export function recordBackupObservation(
    host: AdminBackupHost,
    durationMinutes: number,
    ageMinutes: number,
): Promise<void> {
    return runBackupAction(
        host,
        () => sourcesApi.adminBackupObserve(durationMinutes, ageMinutes),
        'Recorded backup of ' + durationMinutes + ' min (' + ageMinutes + ' min old).',
    );
}

/** Run the scratch restore drill now (result persisted + audited server-side). */
export function runBackupDrill(host: AdminBackupHost): Promise<void> {
    return runBackupAction(host, () => sourcesApi.adminBackupDrillRun(), 'Restore drill finished.');
}

/**
 * Attest one checklist step completion (audit line only; nothing
 * executes). Completion is optimistic UI state: it renders checked
 * immediately and reverts if the attestation request fails.
 */
export async function setChecklistStep(host: AdminBackupHost, step: string, done: boolean): Promise<void> {
    const previous = host.backup.checklistDone[step] === true;
    host.backup = { ...host.backup, checklistDone: { ...host.backup.checklistDone, [step]: done } };
    host.backup = { ...host.backup, busy: true };
    try {
        await sourcesApi.adminBackupChecklist(step, done);
        host.backup.status = 'Checklist ' + step + (done ? ' marked done.' : ' marked not done.');
        host.backup.statusError = false;
        const reloadError = await reloadBackupData(host);
        if (reloadError !== null) {
            host.backup.status = 'Checklist ' + step + ' saved. List refresh failed: ' + reloadError;
            host.backup.statusError = true;
        }
    } catch (err) {
        host.backup = { ...host.backup, checklistDone: { ...host.backup.checklistDone, [step]: previous } };
        host.backup.status = err instanceof Error ? err.message : 'Checklist update failed';
        host.backup.statusError = true;
    } finally {
        host.backup = { ...host.backup, busy: false };
    }
}

const CHECKLIST: Array<{ id: string; label: string; command: string | null }> = [
    { id: 'drain', label: 'Drain complete (previews above read 0 candidates)', command: null },
    {
        id: 'reindex',
        label: 'Rebuild the search index',
        command: 'REINDEX INDEX CONCURRENTLY idx_articles_search_trgm;',
    },
    { id: 'vacuum-bodies', label: 'Reclaim article-body storage', command: 'VACUUM (FULL) article_bodies;' },
    {
        id: 'vacuum-articles',
        label: 'Reclaim article storage (maintenance window; can take the API down)',
        command: 'VACUUM (FULL) articles;',
    },
    { id: 'verify-counts', label: 'Post-restore: row counts sane (articles, feeds, users)', command: null },
    { id: 'verify-objects', label: 'Post-restore: object-store spot checks read back', command: null },
    { id: 'verify-search', label: 'Post-restore: search sanity query returns hits', command: null },
];

function observationText(observation: AdminBackupObservation): string {
    return (
        new Date(observation.recordedAt).toLocaleString() +
        ' · ' +
        observation.durationMinutes +
        ' min backup · ' +
        observation.ageMinutes +
        ' min old'
    );
}

function drillText(drill: AdminDrillRun): string {
    return drill.result + ' · ' + new Date(drill.ranAt).toLocaleString() + (drill.detail ? ' · ' + drill.detail : '');
}

function backupForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-backup-form');
    const label = el('p');
    label.textContent =
        'Operator-attested backup facts. The pressure gate uses the latest observation over the env value. ' +
        'Checklist steps are attestations only; this screen never runs SQL.';
    wrap.appendChild(label);
    const load = button('btn', 'Load backup status', () => host.loadAdminBackup());
    load.disabled = host.backup.busy;
    wrap.appendChild(load);
    const data = host.backup.data;
    if (data?.latestObservation) {
        wrap.appendChild(el('p', undefined, 'Latest attested backup: ' + observationText(data.latestObservation)));
    } else if (data) {
        wrap.appendChild(
            el(
                'p',
                undefined,
                'No attested backup yet. Pressure gate uses the env value: ' + data.envBackupMinutes + ' min.',
            ),
        );
    }
    wrap.appendChild(observationInputs(host));
    if (data?.lastDrill) wrap.appendChild(el('p', undefined, 'Last restore drill: ' + drillText(data.lastDrill)));
    const drill = button('btn', 'Run restore drill', () => host.runBackupDrill());
    drill.disabled = host.backup.busy;
    wrap.appendChild(drill);
    for (const step of CHECKLIST) {
        wrap.appendChild(checklistRow(host, step));
    }
    if (host.backup.status) wrap.appendChild(statusLine(host.backup.status, host.backup.statusError));
    return wrap;
}

function observationInputs(host: PanelHost): HTMLElement {
    const wrap = el('div');
    const duration = numberInput('Backup duration (minutes)');
    const age = numberInput('Backup age (minutes)');
    const record = button('btn', 'Record observation', () => {
        const durationMinutes = Math.trunc(duration.input.valueAsNumber);
        const ageMinutes = Math.trunc(age.input.valueAsNumber);
        if (
            !Number.isFinite(durationMinutes) ||
            !Number.isFinite(ageMinutes) ||
            durationMinutes < 0 ||
            ageMinutes < 0
        ) {
            host.backup = {
                ...host.backup,
                status: 'Enter non-negative whole minutes for duration and age.',
                statusError: true,
            };
            return;
        }
        void host.recordBackupObservation(durationMinutes, ageMinutes);
    });
    record.disabled = host.backup.busy;
    wrap.append(duration.field, age.field, record);
    return wrap;
}

function numberInput(label: string): { field: HTMLElement; input: HTMLInputElement } {
    const input = el('input') as HTMLInputElement;
    input.type = 'number';
    input.min = '0';
    const field = el('label');
    field.append(el('span', undefined, label), input);
    return { field, input };
}

function checklistRow(host: PanelHost, step: { id: string; label: string; command: string | null }): HTMLElement {
    const row = el('div');
    const box = checkboxField(step.label, host.backup.checklistDone[step.id] === true, (checked) =>
        host.setChecklistStep(step.id, checked),
    );
    row.appendChild(box);
    if (step.command) row.appendChild(el('code', undefined, step.command));
    return row;
}

/** Admin backup section: attested inputs, drill status, reclamation checklist. */
export class AdminBackupSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin backup';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.backup.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [backupForm(host)];
    }
}
