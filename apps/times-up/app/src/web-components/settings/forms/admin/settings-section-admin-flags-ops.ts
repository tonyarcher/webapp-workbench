import { type AdminSettingPreview, type AdminSettingRow, sourcesApi } from '../../../../services/api';
import { HttpStatusError } from '../../../../services/api/api-client';
import { button, el, SettingsSectionBase, statusLine } from '../../dom';
import type { PanelHost } from '../../sections';

/** user-api answers 404 (not 403) for a non-admin caller; see AdminJobsHost. */
const HTTP_NOT_FOUND = 404;

/** Admin flags panel state (operator accounts only). */
export interface AdminFlagsOpsUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    rows: AdminSettingRow[] | null;
    drafts: Record<string, string>;
    previews: Record<string, AdminSettingPreview>;
}

export function freshAdminFlagsOpsState(): AdminFlagsOpsUiState {
    const state: AdminFlagsOpsUiState = {
        checked: false,
        probing: false,
        isAdmin: false,
        busy: false,
        status: '',
        statusError: false,
        rows: null,
        drafts: {},
        previews: {},
    };
    return state;
}

/** Element surface the admin flags loader needs. */
export interface AdminFlagsOpsHost {
    flagsOps: AdminFlagsOpsUiState;
}

/** Kick the one-time flags probe (paint calls this before filtering sections). */
export function ensureFlagsOpsProbed(host: AdminFlagsOpsHost): void {
    if (host.flagsOps.checked || host.flagsOps.probing) return;
    host.flagsOps = { ...host.flagsOps, checked: true, probing: true };
    void loadAdminFlagsOps(host);
}

function seedDrafts(host: AdminFlagsOpsHost): void {
    const drafts: Record<string, string> = {};
    for (const row of host.flagsOps.rows ?? []) drafts[row.key] = row.stagedValue ?? row.currentValue;
    host.flagsOps.drafts = drafts;
    host.flagsOps.previews = {};
}

/** Fetch flag rows without touching status text. Returns an error message on failure. */
async function reloadFlagsData(host: AdminFlagsOpsHost): Promise<string | null> {
    try {
        host.flagsOps.rows = await sourcesApi.adminFlags();
        host.flagsOps.checked = true;
        host.flagsOps.isAdmin = true;
        seedDrafts(host);
        return null;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === HTTP_NOT_FOUND) {
            host.flagsOps.checked = true;
            host.flagsOps.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load flags';
    }
}

/** Load the operator flags/thresholds registry (404 for non-admins). */
export async function loadAdminFlagsOps(host: AdminFlagsOpsHost): Promise<void> {
    host.flagsOps = { ...host.flagsOps, busy: true };
    const error = await reloadFlagsData(host);
    if (error === null) {
        if (host.flagsOps.isAdmin) {
            host.flagsOps.status = 'Flags loaded.';
            host.flagsOps.statusError = false;
        }
    } else {
        host.flagsOps.status = error;
        host.flagsOps.statusError = true;
    }
    host.flagsOps = { ...host.flagsOps, busy: false, probing: false };
}

async function runFlagAction(
    host: AdminFlagsOpsHost,
    action: () => Promise<unknown>,
    doneMessage: string,
): Promise<void> {
    host.flagsOps = { ...host.flagsOps, busy: true };
    try {
        await action();
        host.flagsOps.status = doneMessage;
        host.flagsOps.statusError = false;
        const reloadError = await reloadFlagsData(host);
        if (reloadError !== null) {
            host.flagsOps.status = doneMessage + ' List refresh failed: ' + reloadError;
            host.flagsOps.statusError = true;
        }
    } catch (err) {
        host.flagsOps.status = err instanceof Error ? err.message : 'Flag action failed';
        host.flagsOps.statusError = true;
    } finally {
        host.flagsOps = { ...host.flagsOps, busy: false };
    }
}

/** Dry-run preview one edit; stages its confirm token for apply. */
export async function previewAdminFlag(host: AdminFlagsOpsHost, key: string): Promise<void> {
    const draft = host.flagsOps.drafts[key] ?? '';
    host.flagsOps = { ...host.flagsOps, busy: true };
    try {
        const preview = await sourcesApi.adminFlagPreview(key, draft);
        host.flagsOps.previews = { ...host.flagsOps.previews, [key]: preview };
        host.flagsOps.status = 'Preview ready for ' + key + '.';
        host.flagsOps.statusError = false;
    } catch (err) {
        host.flagsOps.status = err instanceof Error ? err.message : 'Preview failed';
        host.flagsOps.statusError = true;
    } finally {
        host.flagsOps = { ...host.flagsOps, busy: false };
    }
}

/** Apply a previewed edit with its confirm token (audited server-side). */
export function applyAdminFlag(host: AdminFlagsOpsHost, key: string): Promise<void> {
    const preview = host.flagsOps.previews[key];
    if (!preview) return Promise.resolve();
    return runFlagAction(
        host,
        () => sourcesApi.adminFlagApply(key, preview.value, preview.confirmToken),
        'Applied ' + key + ' = ' + preview.value + '.',
    );
}

/** Revert one setting to its env default (audited server-side). */
export function revertAdminFlag(host: AdminFlagsOpsHost, key: string): Promise<void> {
    return runFlagAction(host, () => sourcesApi.adminFlagRevert(key), 'Reverted ' + key + ' to env default.');
}

/** Draft edits invalidate any staged preview for the key (value or token). */
function setDraft(host: PanelHost, key: string, value: string): void {
    const previews = { ...host.flagsOps.previews };
    delete previews[key];
    host.flagsOps.drafts = { ...host.flagsOps.drafts, [key]: value };
    host.flagsOps.previews = previews;
}

function boundsText(row: AdminSettingRow): string {
    if (row.kind === 'bool') return 'true/false';
    return (row.minValue ?? '') + '..' + (row.maxValue ?? '');
}

function valueControl(host: PanelHost, row: AdminSettingRow): HTMLElement {
    if (row.kind === 'bool') {
        const select = el('select');
        for (const value of ['true', 'false']) {
            const option = el('option', undefined, value);
            option.value = value;
            option.selected = (host.flagsOps.drafts[row.key] ?? row.currentValue) === value;
            select.appendChild(option);
        }
        select.addEventListener('change', () => {
            setDraft(host, row.key, select.value);
        });
        return select;
    }
    const input = el('input');
    input.type = 'number';
    input.value = host.flagsOps.drafts[row.key] ?? row.currentValue;
    input.min = String(row.minValue ?? '');
    input.max = String(row.maxValue ?? '');
    input.addEventListener('input', () => {
        setDraft(host, row.key, input.value);
    });
    return input;
}

function settingRow(host: PanelHost, row: AdminSettingRow): HTMLElement {
    const wrap = el('div');
    const heading = el('span', undefined, row.description + ' (' + row.key + ')');
    const state = el(
        'span',
        undefined,
        row.currentValue +
            ' · source ' +
            row.source +
            ' · ' +
            boundsText(row) +
            ' · env ' +
            row.envName +
            ' · ' +
            (row.hotReloadable ? 'applies immediately' : 'staged for next deploy'),
    );
    wrap.append(heading, state, valueControl(host, row));
    const preview = button('btn', 'Preview', () => host.previewAdminFlag(row.key));
    preview.disabled = host.flagsOps.busy;
    wrap.appendChild(preview);
    const staged = host.flagsOps.previews[row.key];
    if (staged) {
        wrap.appendChild(el('p', undefined, staged.effect));
        const apply = button('btn', 'Apply', () => host.applyAdminFlag(row.key));
        apply.disabled = host.flagsOps.busy;
        wrap.appendChild(apply);
    }
    if (row.source !== 'env') {
        const revert = button('btn', 'Revert to env', () => host.revertAdminFlag(row.key));
        revert.disabled = host.flagsOps.busy;
        wrap.appendChild(revert);
    }
    return wrap;
}

function flagsForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-flags-form');
    const label = el('p');
    label.textContent =
        'Operator settings with bounds enforced server-side. Hot settings apply immediately; ' +
        'restart-required settings are staged for the next deploy. Secrets are never registrable here.';
    wrap.appendChild(label);
    const load = button('btn', 'Load flags', () => host.loadAdminFlagsOps());
    load.disabled = host.flagsOps.busy;
    wrap.appendChild(load);
    for (const row of host.flagsOps.rows ?? []) wrap.appendChild(settingRow(host, row));
    if (host.flagsOps.status) wrap.appendChild(statusLine(host.flagsOps.status, host.flagsOps.statusError));
    return wrap;
}

/** Admin flags section: operator-only flags/thresholds registry. */
export class AdminFlagsOpsSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin flags';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.flagsOps.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [flagsForm(host)];
    }
}
