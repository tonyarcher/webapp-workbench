import { getScopedItem, setScopedItem } from '../account-scope';
import type { SourceApprovalResult } from '../api/system/api-interests';

const APPROVALS_KEY = 'times-up:source-approvals';

export function loadSourceApprovals(): Map<string, SourceApprovalResult> {
    try {
        const parsed = JSON.parse(getScopedItem(APPROVALS_KEY) ?? '[]') as unknown;
        if (!Array.isArray(parsed)) return new Map();
        return new Map(
            parsed.flatMap((item) => {
                const value = item as Partial<SourceApprovalResult>;
                if (
                    typeof value.sourceId !== 'string' ||
                    typeof value.approvalId !== 'string' ||
                    typeof value.undoUntil !== 'number' ||
                    value.undoUntil <= Date.now()
                )
                    return [];
                return [[value.sourceId, value as SourceApprovalResult] as const];
            }),
        );
    } catch {
        return new Map();
    }
}

export function saveSourceApprovals(approvals: ReadonlyMap<string, SourceApprovalResult>): void {
    try {
        setScopedItem(APPROVALS_KEY, JSON.stringify([...approvals.values()]));
    } catch {
        // Undo remains available for the current session.
    }
}
