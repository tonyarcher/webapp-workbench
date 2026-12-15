import { type AdminAccessResult, type AdminAuditTimelineResult, sourcesApi } from '../../../../services/api';
import { HttpStatusError } from '../../../../services/api/api-client';
import { button, el, SettingsSectionBase, statusLine } from '../../dom';
import type { PanelHost } from '../../sections';

/** user-api answers 404 (not 403) for a non-admin caller; see AdminJobsHost. */
const HTTP_NOT_FOUND = 404;
const DAY_PARTS = ['', 'night', 'morning', 'afternoon', 'evening'];

/** Admin audit/access panel state (operator accounts only). */
export interface AdminAuditOpsUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    actionPrefix: string;
    actor: string;
    dayPart: string;
    timeline: AdminAuditTimelineResult | null;
    access: AdminAccessResult | null;
}

export function freshAdminAuditOpsState(): AdminAuditOpsUiState {
    const state: AdminAuditOpsUiState = {
        checked: false,
        probing: false,
        isAdmin: false,
        busy: false,
        status: '',
        statusError: false,
        actionPrefix: '',
        actor: '',
        dayPart: '',
        timeline: null,
        access: null,
    };
    return state;
}

/** Element surface the admin audit-ops loader needs. */
export interface AdminAuditOpsHost {
    auditOps: AdminAuditOpsUiState;
}

/** Kick the one-time audit-ops probe (paint calls this before filtering sections). */
export function ensureAuditOpsProbed(host: AdminAuditOpsHost): void {
    if (host.auditOps.checked || host.auditOps.probing) return;
    host.auditOps = { ...host.auditOps, checked: true, probing: true };
    void loadAdminAuditOps(host);
}

function filters(host: AdminAuditOpsHost): {
    actionPrefix: string | undefined;
    actor: string | undefined;
    dayPart: string | undefined;
} {
    const state = host.auditOps;
    return {
        actionPrefix: state.actionPrefix.trim() || undefined,
        actor: state.actor.trim() || undefined,
        dayPart: state.dayPart || undefined,
    };
}

/** Fetch timeline + access without touching status text. Returns an error message on failure. */
async function reloadAuditOpsData(host: AdminAuditOpsHost): Promise<string | null> {
    const active = filters(host);
    try {
        host.auditOps.timeline = await sourcesApi.adminAuditTimeline(active.actionPrefix, active.actor, active.dayPart);
        host.auditOps.checked = true;
        host.auditOps.isAdmin = true;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === HTTP_NOT_FOUND) {
            host.auditOps.checked = true;
            host.auditOps.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load audit timeline';
    }
    try {
        host.auditOps.access = await sourcesApi.adminAccess();
    } catch {
        host.auditOps.access = null;
    }
    return null;
}

/** Load the operator audit timeline and access counters (404 for non-admins). */
export async function loadAdminAuditOps(host: AdminAuditOpsHost): Promise<void> {
    host.auditOps = { ...host.auditOps, busy: true };
    const error = await reloadAuditOpsData(host);
    if (error === null) {
        if (host.auditOps.isAdmin) {
            host.auditOps.status = 'Audit timeline loaded.';
            host.auditOps.statusError = false;
        }
    } else {
        host.auditOps.status = error;
        host.auditOps.statusError = true;
    }
    host.auditOps = { ...host.auditOps, busy: false, probing: false };
}

function download(name: string, content: string, mime: string): void {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
}

/** Export the filtered timeline as JSON or text and download it (audited server-side). */
export async function exportAdminAudit(host: AdminAuditOpsHost, format: string): Promise<void> {
    host.auditOps = { ...host.auditOps, busy: true };
    try {
        const active = filters(host);
        const result = await sourcesApi.adminAuditExport(format, active.actionPrefix, active.actor, active.dayPart);
        const mime = format === 'json' ? 'application/json' : 'text/plain';
        download('audit-export.' + format, result.content, mime);
        host.auditOps.status = 'Audit export downloaded.';
        host.auditOps.statusError = false;
    } catch (err) {
        host.auditOps.status = err instanceof Error ? err.message : 'Audit export failed';
        host.auditOps.statusError = true;
    } finally {
        host.auditOps = { ...host.auditOps, busy: false };
    }
}

function countsText(rows: { key: string; count: number }[]): string {
    return rows.length === 0 ? 'none recorded' : rows.map((r) => r.key + ' ' + r.count).join(' · ');
}

function accessBlock(access: AdminAccessResult): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Access (last ' + access.windowDays + ' days)'));
    const lines = [
        'Token rejections: ' + countsText(access.authRejections),
        'Requests by status: ' + countsText(access.httpByStatusClass),
        'Admin routes by status: ' + countsText(access.adminByStatusClass),
        'Request latency: ' + countsText(access.httpLatencyBuckets),
        'Audit retention: ' + access.auditRetentionDays + ' days. ' + access.userApiAuthNote,
    ];
    for (const line of lines) block.appendChild(el('p', undefined, line));
    return block;
}

function timelineBlock(host: PanelHost): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Audit timeline'));
    const rows = host.auditOps.timeline?.rows ?? [];
    if (rows.length === 0) block.appendChild(el('p', undefined, 'No audit rows match.'));
    for (const row of rows) {
        const item = el('p');
        item.textContent =
            new Date(row.createdAt).toLocaleString() +
            ' · ' +
            row.actor +
            ' · ' +
            row.action +
            (row.detail ? ' · ' + row.detail : '');
        block.appendChild(item);
    }
    return block;
}

function filterControls(host: PanelHost): HTMLElement {
    const wrap = el('div');
    const action = el('input');
    action.type = 'text';
    action.placeholder = 'Action prefix (admin.)';
    action.value = host.auditOps.actionPrefix;
    action.addEventListener('input', () => {
        host.auditOps.actionPrefix = action.value;
    });
    const actor = el('input');
    actor.type = 'text';
    actor.placeholder = 'Actor user id';
    actor.value = host.auditOps.actor;
    actor.addEventListener('input', () => {
        host.auditOps.actor = actor.value;
    });
    const dayPart = el('select');
    for (const part of DAY_PARTS) {
        const option = el('option', undefined, part === '' ? 'All day' : part);
        option.value = part;
        option.selected = host.auditOps.dayPart === part;
        dayPart.appendChild(option);
    }
    dayPart.addEventListener('change', () => {
        host.auditOps.dayPart = dayPart.value;
    });
    wrap.append(action, actor, dayPart);
    return wrap;
}

function auditOpsForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-audit-ops-form');
    const label = el('p');
    label.textContent = 'Who did what, and access counters. Actions and counts only — no IPs, tokens, or payloads.';
    wrap.appendChild(label);
    wrap.appendChild(filterControls(host));
    const load = button('btn', 'Load audit', () => host.loadAdminAuditOps());
    load.disabled = host.auditOps.busy;
    wrap.appendChild(load);
    const exportJson = button('btn', 'Export JSON', () => host.exportAdminAudit('json'));
    exportJson.disabled = host.auditOps.busy;
    wrap.appendChild(exportJson);
    const exportText = button('btn', 'Export text', () => host.exportAdminAudit('text'));
    exportText.disabled = host.auditOps.busy;
    wrap.appendChild(exportText);
    if (host.auditOps.access !== null) wrap.appendChild(accessBlock(host.auditOps.access));
    wrap.appendChild(timelineBlock(host));
    if (host.auditOps.status) wrap.appendChild(statusLine(host.auditOps.status, host.auditOps.statusError));
    return wrap;
}

/** Admin audit-ops section: operator-only audit timeline and access counters. */
export class AdminAuditOpsSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin audit ops';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.auditOps.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [auditOpsForm(host)];
    }
}
