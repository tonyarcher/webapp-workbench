import { type AdminPushOpsResult, sourcesApi } from '../../../../services/api';
import { HttpStatusError } from '../../../../services/api/api-client';
import { button, el, SettingsSectionBase, statusLine } from '../../dom';
import type { PanelHost } from '../../sections';

/** user-api answers 404 (not 403) for a non-admin caller; see AdminJobsHost. */
const HTTP_NOT_FOUND = 404;
const MINUTES_PER_HOUR = 60;

/** Admin push-ops panel state (operator accounts only). */
export interface AdminPushOpsUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    data: AdminPushOpsResult | null;
}

export function freshAdminPushOpsState(): AdminPushOpsUiState {
    const state: AdminPushOpsUiState = {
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

/** Element surface the admin push-ops loader needs. */
export interface AdminPushOpsHost {
    pushOps: AdminPushOpsUiState;
}

/** Kick the one-time push-ops probe (paint calls this before filtering sections). */
export function ensurePushOpsProbed(host: AdminPushOpsHost): void {
    if (host.pushOps.checked || host.pushOps.probing) return;
    host.pushOps = { ...host.pushOps, checked: true, probing: true };
    void loadAdminPushOps(host);
}

/** Fetch push-ops data without touching status text. Returns an error message on failure. */
async function reloadPushOpsData(host: AdminPushOpsHost): Promise<string | null> {
    try {
        host.pushOps.data = await sourcesApi.adminPushOps();
        host.pushOps.checked = true;
        host.pushOps.isAdmin = true;
        return null;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === HTTP_NOT_FOUND) {
            host.pushOps.checked = true;
            host.pushOps.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load push ops';
    }
}

/** Load the operator notification-operations surface (404 for non-admins). */
export async function loadAdminPushOps(host: AdminPushOpsHost): Promise<void> {
    host.pushOps = { ...host.pushOps, busy: true };
    const error = await reloadPushOpsData(host);
    if (error === null) {
        if (host.pushOps.isAdmin) {
            host.pushOps.status = 'Push ops loaded.';
            host.pushOps.statusError = false;
        }
    } else {
        host.pushOps.status = error;
        host.pushOps.statusError = true;
    }
    host.pushOps = { ...host.pushOps, busy: false, probing: false };
}

/** Send a labelled test push to the operator's own subscriptions only (audited). */
export async function sendPushTest(host: AdminPushOpsHost): Promise<void> {
    if (!window.confirm('Send a test push to your own devices?')) return;
    host.pushOps = { ...host.pushOps, busy: true };
    try {
        const result = await sourcesApi.adminPushTestSend();
        host.pushOps.status =
            'Test sent: ' +
            result.sent +
            ' sent, ' +
            result.gone +
            ' gone, ' +
            result.failed +
            ' failed (' +
            result.subscriptions +
            ' subscriptions).';
        host.pushOps.statusError = false;
        await reloadPushOpsData(host);
    } catch (err) {
        host.pushOps.status = err instanceof Error ? err.message : 'Test send failed';
        host.pushOps.statusError = true;
    } finally {
        host.pushOps = { ...host.pushOps, busy: false };
    }
}

function minuteText(minute: number): string {
    const hours = Math.floor(minute / MINUTES_PER_HOUR);
    const mins = minute % MINUTES_PER_HOUR;
    return String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0');
}

function deliveryBlock(data: AdminPushOpsResult): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Subscriptions and delivery (30 days)'));
    const platforms = data.subscriptionsByPlatform.map((p) => p.platform + ' ' + p.count).join(' · ');
    const line =
        data.subscriptionTotal +
        ' subscriptions across ' +
        data.subscriptionUsers +
        ' users (' +
        (platforms === '' ? 'none' : platforms) +
        ') · your devices ' +
        data.operatorSubscriptions +
        ' · sent ' +
        data.sent30d +
        ' · gone ' +
        data.gone30d +
        ' · failed ' +
        data.failed30d +
        ' · briefings today ' +
        data.briefingsToday;
    block.appendChild(el('p', undefined, line));
    return block;
}

function pendingBlock(data: AdminPushOpsResult): HTMLElement {
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Pending'));
    const line =
        data.pendingAlerts +
        ' alert hits and ' +
        data.pendingClusters +
        ' breaking-cluster updates waiting to push (your alerts only).';
    block.appendChild(el('p', undefined, line));
    if (data.alerts.length === 0) block.appendChild(el('p', undefined, 'No active alerts with hits.'));
    for (const alert of data.alerts) {
        const row = el('p');
        row.textContent =
            alert.title +
            ': ' +
            alert.hitCount +
            ' hits · delivered baseline ' +
            alert.deliveredBaseline +
            ' · push ' +
            (alert.pushEnabled ? 'on' : 'off');
        block.appendChild(row);
    }
    return block;
}

function quietBlock(data: AdminPushOpsResult): HTMLElement {
    const quiet = data.quietHours;
    const block = el('div');
    block.appendChild(el('h3', undefined, 'Your notification settings (read-only here)'));
    const window = quiet.enabled
        ? minuteText(quiet.startMinute) + '-' + minuteText(quiet.endMinute) + ' (' + (quiet.zoneId ?? 'no zone') + ')'
        : 'off';
    const line =
        'Notifications ' +
        (data.notificationsEnabled ? 'on' : 'off') +
        ' · quiet hours ' +
        window +
        ' · ' +
        (quiet.currentlyQuiet ? 'quiet right now' : 'not quiet right now') +
        '. Edit these in reader settings above.';
    block.appendChild(el('p', undefined, line));
    return block;
}

function pushOpsForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-push-ops-form');
    const label = el('p');
    label.textContent =
        'Notification delivery health. Aggregate counts only — no endpoints or device identifiers are shown.';
    wrap.appendChild(label);
    const load = button('btn', 'Load push ops', () => host.loadAdminPushOps());
    load.disabled = host.pushOps.busy;
    wrap.appendChild(load);
    const data = host.pushOps.data;
    if (data !== null) {
        wrap.appendChild(deliveryBlock(data));
        wrap.appendChild(pendingBlock(data));
        wrap.appendChild(quietBlock(data));
    }
    const test = button('btn', 'Send test push', () => host.sendPushTest());
    test.disabled = host.pushOps.busy;
    wrap.appendChild(test);
    if (host.pushOps.status) wrap.appendChild(statusLine(host.pushOps.status, host.pushOps.statusError));
    return wrap;
}

/** Admin push-ops section: operator-only notification operations. */
export class AdminPushOpsSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin push ops';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.pushOps.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [pushOpsForm(host)];
    }
}
