import { ApiDomain } from '../api-domain';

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
    highlight?: string | null | undefined;
}

export interface LaneResult {
    builtAt: number;
    rows: LaneRow[];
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

const DEFAULT_ACTIONS_LIMIT = 20;

/** Interests, their sources, and the import batches that learn them. */
export class InterestsApi extends ApiDomain {
    list(): Promise<InterestJson[]> {
        return this.get('/interests');
    }

    async edit(id: string, changes: InterestEdit): Promise<boolean> {
        const res = await this.post<{ ok?: boolean }>('/interests/edit', { id, ...changes });
        return res.ok === true;
    }

    async add(kind: string, label: string): Promise<string | null> {
        const res = await this.post<{ id?: string | null }>('/interests/add', { kind, label });
        return typeof res.id === 'string' ? res.id : null;
    }

    async forget(id: string, reason: string): Promise<boolean> {
        const res = await this.post<{ ok?: boolean }>('/interests/forget', { id, reason });
        return res.ok === true;
    }

    async merge(id: string, targetId: string): Promise<boolean> {
        const res = await this.post<{ ok?: boolean }>('/interests/merge', { id, targetId });
        return res.ok === true;
    }

    report(): Promise<InterestImportReport> {
        return this.get('/interests/report');
    }

    reportText(): Promise<string> {
        return this.text('/interests/report.txt');
    }

    importReport(report: InterestImportReport, overwrite = false): Promise<InterestReportImportResult> {
        const query = overwrite ? '?overwrite=true' : '';
        return this.post(`/interests/import/report${query}`, report);
    }

    actions(limit = DEFAULT_ACTIONS_LIMIT): Promise<InterestAction[]> {
        return this.get(`/interests/actions?limit=${limit}`);
    }

    sources(): Promise<InterestSourceJson[]> {
        return this.get('/interests/sources');
    }

    private postImport(path: string, topics: string, sources: string, signal?: AbortSignal): Promise<ImportResult> {
        return this.post(path, { topics, sources }, signal ? { signal } : undefined);
    }

    /** Parse and review only; the API writes nothing. */
    previewImport(topics: string, sources: string): Promise<ImportResult> {
        return this.postImport('/interests/import/preview', topics, sources);
    }

    /** Apply the reviewed lists; exact re-imports return applied=false. */
    import(topics: string, sources: string, signal?: AbortSignal): Promise<ImportResult> {
        return this.postImport('/interests/import', topics, sources, signal);
    }

    batch(batchId: string): Promise<ImportBatchStatus> {
        return this.get(`/interests/import/${encodeURIComponent(batchId)}`);
    }

    batchResults(batchId: string): Promise<ImportCandidateJson[]> {
        return this.get(`/interests/import/${encodeURIComponent(batchId)}/results`);
    }

    async cancelBatch(batchId: string): Promise<boolean> {
        const res = await this.post<{ ok?: boolean }>(`/interests/import/${encodeURIComponent(batchId)}/cancel`);
        return res.ok === true;
    }

    sourceCandidates(sourceId: string): Promise<SourceCandidateResponse> {
        return this.post(`/interests/sources/${encodeURIComponent(sourceId)}/candidates`);
    }

    approvalPreview(sourceId: string, feedUrl: string, title: string): Promise<SourceApprovalPreview> {
        return this.post(`/interests/sources/${encodeURIComponent(sourceId)}/approval-preview`, { feedUrl, title });
    }

    approveSource(sourceId: string, feedUrl: string, title: string): Promise<SourceApprovalResult> {
        return this.post(`/interests/sources/${encodeURIComponent(sourceId)}/approve`, {
            feedUrl,
            title,
            confirm: 'approve',
        });
    }

    async undoApproval(approvalId: string): Promise<boolean> {
        const res = await this.post<{ undone?: boolean }>(
            `/interests/sources/approvals/${encodeURIComponent(approvalId)}/undo`,
        );
        return res.undone === true;
    }

    sourcePicks(): Promise<SourcePick[]> {
        return this.get('/interests/source-picks');
    }

    wirePicks(): Promise<WirePick[]> {
        return this.get('/interests/wire-picks');
    }

    lane(): Promise<LaneResult> {
        return this.get('/interests/lane');
    }

    async feedback(interestKey: string, action: string): Promise<number> {
        const res = await this.post<{ newWeight: number }>('/interests/feedback', { interestKey, action });
        return res.newWeight;
    }
}

export const interestsApi = new InterestsApi();
