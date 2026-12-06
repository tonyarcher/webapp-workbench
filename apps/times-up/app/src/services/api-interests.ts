import { API_VERSION, API_VERSION_HEADER, AuthError, authedFetch, errorMessage } from './api-client';

const UNAUTHORIZED_STATUS = 401;

export interface InterestJson {
    id: string;
    kind: string;
    label: string;
    key: string;
    weight: number;
    origin: string;
    enabled: boolean;
}

export interface InterestSourceJson {
    id: string;
    label: string;
    key: string;
    host: string | null;
    feedId: string | null;
    resolved: boolean;
    validated: boolean;
    confidence: number;
    skippedAt?: number | null | undefined;
    skipReason?: string | null | undefined;
}

export interface QuarantinedLabel {
    label: string;
    reason: string;
}

export interface ImportReport {
    count: number;
    unique: number;
    duplicates: number;
    quarantined: number;
    top: string[];
    quarantinedLabels: string[];
    quarantinedRows: QuarantinedLabel[];
}

export interface ImportResult {
    fingerprint: string;
    topics: ImportReport;
    sources: ImportReport;
    applied: boolean;
    batchId?: string | null | undefined;
}

export interface ImportBatchStatus {
    id: string;
    state: 'running' | 'done' | 'stopped';
    parsed: number;
    resolved: number;
    discovered: number;
    failed: number;
    pending: number;
    createdAt: number;
    updatedAt: number;
}

export interface ImportCandidateJson {
    id: string;
    label: string;
    host: string | null;
    feedId: string | null;
    resolved: boolean;
    validated: boolean;
    confidence: number;
    lastCheckedAt: number | null;
    nextAttemptAt: number | null;
    skippedAt: number | null;
    skipReason: string | null;
}

export interface CandidateFeedJson {
    url: string;
    title: string;
    type: string;
    confidence: number;
    recentTitles: string[];
    lastPublished: number | null;
}

export interface SourceCandidateResponse {
    label: string;
    host: string | null;
    feeds: CandidateFeedJson[];
}

export interface SourceApprovalPreview {
    wouldCreate: boolean;
    feedUrl: string;
    title: string;
    host: string;
    reason: string;
    confirmToken: string;
    undoWindowSeconds: number;
}

export interface SourceApprovalResult {
    feedId: string;
    created: boolean;
    approvalId: string;
    undoUntil: number;
    sourceId?: string | undefined;
}

export interface SourcePick {
    articleId: string;
    title: string;
    sourceLabel: string;
    score: number;
    publishedAt: number;
}

export interface WirePick {
    id: string;
    title: string;
    url: string;
    source: string;
    interest: string;
    publishedAt: number;
}

export interface LaneRow {
    articleId: string;
    title: string;
    score: number;
    reason: string;
    sourceLabel?: string | null | undefined;
    interestKey?: string | null | undefined;
    interestLabel?: string | null | undefined;
}

export interface LaneResult {
    builtAt: number;
    rows: LaneRow[];
}

export async function fetchInterests(): Promise<InterestJson[]> {
    const res = await authedFetch('/interests');
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as InterestJson[];
}

export interface InterestReportRow {
    kind: string;
    label: string;
    key: string;
    decision: string;
    reason: string;
    weight: number;
    host?: string | null | undefined;
    feedUrl?: string | null | undefined;
    editedAt?: number | undefined;
    lastHitAt?: number | undefined;
    skippedAt?: number | undefined;
    skipReason?: string | undefined;
}

export interface InterestImportConflict {
    kind: string;
    key: string;
    label: string;
    reason: string;
}

export interface InterestReportImportResult {
    imported: number;
    conflicts: InterestImportConflict[];
}

export interface InterestImportReport {
    version: number;
    generatedAt: number;
    rows: InterestReportRow[];
}

export interface InterestAction {
    kind: string;
    state: string;
    processed: number;
    total: number;
    durationMs: number;
    createdAt: number;
}

export interface InterestEdit {
    label?: string | undefined;
    weight?: number | undefined;
    enabled?: boolean | undefined;
    kind?: string | undefined;
}

export async function editInterest(id: string, changes: InterestEdit): Promise<boolean> {
    const res = await authedFetch('/interests/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ id, ...changes }),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return ((await res.json()) as { ok?: boolean }).ok === true;
}

export async function addInterest(kind: string, label: string): Promise<string | null> {
    const res = await authedFetch('/interests/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ kind, label }),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    const id = ((await res.json()) as { id?: string | null }).id;
    return typeof id === 'string' ? id : null;
}

export async function forgetInterest(id: string, reason: string): Promise<boolean> {
    const res = await authedFetch('/interests/forget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ id, reason }),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return ((await res.json()) as { ok?: boolean }).ok === true;
}

export async function mergeInterests(id: string, targetId: string): Promise<boolean> {
    const res = await authedFetch('/interests/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ id, targetId }),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return ((await res.json()) as { ok?: boolean }).ok === true;
}

export async function fetchInterestReport(): Promise<InterestImportReport> {
    const res = await authedFetch('/interests/report');
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as InterestImportReport;
}

export async function fetchInterestReportText(): Promise<string> {
    const res = await authedFetch('/interests/report.txt');
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return res.text();
}

export async function importInterestReport(
    report: InterestImportReport,
    overwrite = false,
): Promise<InterestReportImportResult> {
    const query = overwrite ? '?overwrite=true' : '';
    const res = await authedFetch(`/interests/import/report${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify(report),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as InterestReportImportResult;
}

export async function fetchInterestActions(limit = 20): Promise<InterestAction[]> {
    const res = await authedFetch(`/interests/actions?limit=${limit}`);
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as InterestAction[];
}

export async function fetchInterestSources(): Promise<InterestSourceJson[]> {
    const res = await authedFetch('/interests/sources');
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as InterestSourceJson[];
}

async function postImport(path: string, topics: string, sources: string, signal?: AbortSignal): Promise<ImportResult> {
    const res = await authedFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ topics, sources }),
        ...(signal ? { signal } : {}),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as ImportResult;
}

/** Parse and review only; the API writes nothing. */
export function previewInterests(topics: string, sources: string): Promise<ImportResult> {
    return postImport('/interests/import/preview', topics, sources);
}

/** Apply the reviewed lists; exact re-imports return applied=false. */
export function importInterests(topics: string, sources: string, signal?: AbortSignal): Promise<ImportResult> {
    return postImport('/interests/import', topics, sources, signal);
}

export async function fetchImportBatch(batchId: string): Promise<ImportBatchStatus> {
    const res = await authedFetch(`/interests/import/${encodeURIComponent(batchId)}`);
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as ImportBatchStatus;
}

export async function fetchImportBatchResults(batchId: string): Promise<ImportCandidateJson[]> {
    const res = await authedFetch(`/interests/import/${encodeURIComponent(batchId)}/results`);
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as ImportCandidateJson[];
}

export async function cancelImportBatch(batchId: string): Promise<boolean> {
    const res = await authedFetch(`/interests/import/${encodeURIComponent(batchId)}/cancel`, {
        method: 'POST',
        headers: { [API_VERSION_HEADER]: API_VERSION },
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return ((await res.json()) as { ok?: boolean }).ok === true;
}

export async function fetchSourceCandidates(sourceId: string): Promise<SourceCandidateResponse> {
    const res = await authedFetch(`/interests/sources/${encodeURIComponent(sourceId)}/candidates`, {
        method: 'POST',
        headers: { [API_VERSION_HEADER]: API_VERSION },
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as SourceCandidateResponse;
}

export async function previewSourceApproval(
    sourceId: string,
    feedUrl: string,
    title: string,
): Promise<SourceApprovalPreview> {
    const res = await authedFetch(`/interests/sources/${encodeURIComponent(sourceId)}/approval-preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ feedUrl, title }),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as SourceApprovalPreview;
}

export async function approveSourceFeed(
    sourceId: string,
    feedUrl: string,
    title: string,
): Promise<SourceApprovalResult> {
    const res = await authedFetch(`/interests/sources/${encodeURIComponent(sourceId)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ feedUrl, title, confirm: 'approve' }),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as SourceApprovalResult;
}

export async function undoSourceApproval(approvalId: string): Promise<boolean> {
    const res = await authedFetch(`/interests/sources/approvals/${encodeURIComponent(approvalId)}/undo`, {
        method: 'POST',
        headers: { [API_VERSION_HEADER]: API_VERSION },
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    const json = (await res.json()) as { undone?: boolean };
    return json.undone === true;
}

export async function fetchSourcePicks(): Promise<SourcePick[]> {
    const res = await authedFetch('/interests/source-picks');
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as SourcePick[];
}

export async function fetchWirePicks(): Promise<WirePick[]> {
    const res = await authedFetch('/interests/wire-picks');
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as WirePick[];
}

export async function fetchLane(): Promise<LaneResult> {
    const res = await authedFetch('/interests/lane');
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as LaneResult;
}

export async function postFeedback(interestKey: string, action: string): Promise<number> {
    const res = await authedFetch('/interests/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION },
        body: JSON.stringify({ interestKey, action }),
    });
    if (res.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!res.ok) throw new Error(await errorMessage(res));
    const json = (await res.json()) as { newWeight: number };
    return json.newWeight;
}
