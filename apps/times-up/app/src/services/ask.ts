import type { AskRequestBody } from '../packages/core/types';

const EXPECTED_ID_PARTS = 3;

export type AskScopeKind = 'all' | 'folder' | 'feed' | 'board';

export type AskRequestBuild = { request: AskRequestBody } | { error: string };

const DAY_MS = 86_400_000;

const SCOPE_LABELS: Record<Exclude<AskScopeKind, 'all'>, string> = {
    folder: 'folder',
    feed: 'feed',
    board: 'board',
};

/** Inclusive start-of-day UTC ms for a yyyy-mm-dd input, or null when unset/invalid. */
function dayStartMs(date: string): number | null {
    const parts = date.trim().split('-').map(Number);
    if (parts.length !== EXPECTED_ID_PARTS || parts.some((n) => !Number.isFinite(n))) return null;
    const [year, month, day] = parts as [number, number, number];
    return Date.UTC(year, month - 1, day);
}

/** Keep the dependent scope select and component state in agreement: default to the first option. */
export function syncedScopeId(scopeKind: AskScopeKind, scopeId: string, optionIds: readonly string[]): string {
    if (scopeKind === 'all') return '';
    if (optionIds.length === 0) return scopeId;
    return optionIds.includes(scopeId) ? scopeId : (optionIds[0] ?? scopeId);
}

/** Build the POST /ask body from picker state; validation errors stay client-side. */
export function buildAskRequest(
    questionText: string,
    scopeKind: AskScopeKind,
    scopeId: string,
    fromDate: string,
    toDate: string,
): AskRequestBuild {
    const question = questionText.trim();
    if (!question) return { error: 'Ask a question first.' };
    let scope: string | undefined;
    if (scopeKind !== 'all') {
        if (!scopeId) return { error: `Choose a ${SCOPE_LABELS[scopeKind]} to search.` };
        scope = `${scopeKind}:${scopeId}`;
    }
    const fromMs = fromDate.trim() ? dayStartMs(fromDate) : undefined;
    const toMs = toDate.trim() ? dayStartMs(toDate) : undefined;
    if ((fromDate.trim() && fromMs === null) || (toDate.trim() && toMs === null)) {
        return { error: 'Invalid date.' };
    }
    const endMs = toMs === null || toMs === undefined ? undefined : toMs + DAY_MS - 1;
    if (fromMs !== undefined && fromMs !== null && endMs !== undefined && fromMs > endMs) {
        return { error: 'From date is after the To date.' };
    }
    return {
        request: {
            question,
            ...(scope ? { scope } : {}),
            ...(fromMs !== undefined && fromMs !== null ? { fromMs } : {}),
            ...(endMs !== undefined ? { toMs: endMs } : {}),
            limit: 8,
        },
    };
}
