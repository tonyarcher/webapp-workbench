import { sourcesApi, type AdminJobStatus, type AdminJobsResult } from '../../../services/api';
import { HttpStatusError } from '../../../services/api/api-client';
import { button, el, statusLine } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

/** user-api answers 404 (not 403) for a non-admin caller; see AdminJobsHost. */
const HTTP_NOT_FOUND = 404;

/** Admin jobs panel state (operator accounts only). */
export interface AdminJobsUiState {
    checked: boolean;
    probing: boolean;
    isAdmin: boolean;
    busy: boolean;
    status: string;
    statusError: boolean;
    data: AdminJobsResult | null;
}

export function freshAdminJobsState(): AdminJobsUiState {
    const state: AdminJobsUiState = {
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

/** Element surface the admin jobs loader needs. */
export interface AdminJobsHost {
    jobs: AdminJobsUiState;
}

/** Kick the one-time jobs probe (paint calls this before filtering sections). */
export function ensureJobsProbed(host: AdminJobsHost): void {
    // checked settles on the first completed probe (success, 404, or any
    // failure): retrying on every paint would loop forever against a down
    // API. probing only guards concurrent in-flight probes from repaints.
    if (host.jobs.checked || host.jobs.probing) return;
    host.jobs = { ...host.jobs, checked: true, probing: true };
    void loadAdminJobs(host);
}

/**
 * Fetch jobs data without touching status text. Returns an error
 * message on failure (the probe settles either way; see ensureJobsProbed).
 */
async function reloadJobsData(host: AdminJobsHost): Promise<string | null> {
    try {
        host.jobs.data = await sourcesApi.adminJobs();
        host.jobs.checked = true;
        host.jobs.isAdmin = true;
        return null;
    } catch (err) {
        if (err instanceof HttpStatusError && err.status === HTTP_NOT_FOUND) {
            host.jobs.checked = true;
            host.jobs.isAdmin = false;
            return null;
        }
        return err instanceof Error ? err.message : 'Could not load jobs';
    }
}

/** Load the operator jobs dashboard (404 for non-admins). */
export async function loadAdminJobs(host: AdminJobsHost): Promise<void> {
    host.jobs = { ...host.jobs, busy: true };
    const error = await reloadJobsData(host);
    if (error === null) {
        if (host.jobs.isAdmin) {
            host.jobs.status = 'Jobs loaded.';
            host.jobs.statusError = false;
        }
    } else {
        host.jobs.status = error;
        host.jobs.statusError = true;
    }
    host.jobs = { ...host.jobs, busy: false, probing: false };
}

/** Pause or resume one scheduled job (audited server-side). */
export async function setJobPaused(host: AdminJobsHost, jobId: string, paused: boolean): Promise<void> {
    host.jobs = { ...host.jobs, busy: true };
    try {
        if (paused) {
            await sourcesApi.adminJobPause(jobId);
        } else {
            await sourcesApi.adminJobResume(jobId);
        }
        host.jobs.status = (paused ? 'Paused ' : 'Resumed ') + jobId + '.';
        host.jobs.statusError = false;
        await reloadJobsData(host);
    } catch (err) {
        host.jobs.status = err instanceof Error ? err.message : 'Job action failed';
        host.jobs.statusError = true;
    } finally {
        host.jobs = { ...host.jobs, busy: false };
    }
}

/** Run one bounded job batch now, after an explicit confirm (audited server-side). */
export async function runJobNow(host: AdminJobsHost, jobId: string): Promise<void> {
    if (!window.confirm('Run ' + jobId + ' now?')) return;
    host.jobs = { ...host.jobs, busy: true };
    try {
        const result = await sourcesApi.adminJobRunNow(jobId);
        host.jobs.status = 'Ran ' + jobId + ' (' + (result.ranCount ?? 0) + ' affected).';
        host.jobs.statusError = false;
        await reloadJobsData(host);
    } catch (err) {
        host.jobs.status = err instanceof Error ? err.message : 'Run failed';
        host.jobs.statusError = true;
    } finally {
        host.jobs = { ...host.jobs, busy: false };
    }
}

function stateText(job: AdminJobStatus): string {
    if (job.state === 'never-run') return 'Never run';
    if (job.state === 'paused') return 'Paused';
    if (job.state === 'failing') return 'Failing (' + job.consecutiveFailures + 'x)';
    return 'OK';
}

function lastRunText(job: AdminJobStatus): string {
    if (job.lastFinishedAt === null) return 'never';
    const when = new Date(job.lastFinishedAt).toLocaleString();
    return job.lastDurationMs === null ? when : when + ' · ' + job.lastDurationMs + ' ms';
}

function jobsForm(host: PanelHost): HTMLElement {
    const wrap = el('div', 'admin-jobs-form');
    const label = el('p');
    label.textContent = 'Scheduled work state. Counts and states only; no article content is shown here.';
    wrap.appendChild(label);
    const load = button('btn', 'Load jobs', () => host.loadAdminJobs());
    load.disabled = host.jobs.busy;
    wrap.appendChild(load);
    const jobs = host.jobs.data?.jobs ?? [];
    for (const job of jobs) {
        const row = el('div');
        const heading = el('span', undefined, job.label + ' (' + job.schedule + ')');
        const state = el('span', undefined, stateText(job) + ' · last run ' + lastRunText(job));
        row.append(heading, state);
        if (job.lastError) row.appendChild(el('span', undefined, job.lastError));
        const toggle = button('btn', job.paused ? 'Resume' : 'Pause', () => host.setJobPaused(job.jobId, !job.paused));
        toggle.disabled = host.jobs.busy;
        row.appendChild(toggle);
        if (job.runNowAvailable) {
            const run = button('btn', 'Run now', () => host.runJobNow(job.jobId));
            run.disabled = host.jobs.busy;
            row.appendChild(run);
        }
        wrap.appendChild(row);
    }
    if (host.jobs.status) wrap.appendChild(statusLine(host.jobs.status, host.jobs.statusError));
    return wrap;
}

/** Admin jobs section: operator-only scheduled-work status and actions. */
export class AdminJobsSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Admin jobs';

    /** Hidden until the probe confirms an operator account (404 = not admin). */
    override isVisible(host: PanelHost): boolean {
        return host.jobs.isAdmin;
    }

    protected buildBody(host: PanelHost): Node[] {
        return [jobsForm(host)];
    }
}
