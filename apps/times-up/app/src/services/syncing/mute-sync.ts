import { getScopedItem, setScopedItem } from '../account-scope';
import { AuthError, authedFetch, errorMessage } from '../api/api-client';
import type { MuteRule } from '../filters/mute-rules';

const UNAUTHORIZED_STATUS = 401;
const CONFLICT_STATUS = 409;

export interface MuteRulesResponse {
    version: number;
    rules: MuteRule[];
}

export interface MuteSyncConflictBody {
    error: string;
    version: number;
    rules: MuteRule[];
}

export class MuteSyncConflict extends Error {
    readonly version: number;
    readonly rules: MuteRule[];

    constructor(body: MuteSyncConflictBody) {
        super(body.error);
        this.name = 'MuteSyncConflict';
        this.version = body.version;
        this.rules = body.rules;
    }
}

const MUTE_VERSION_KEY = 'times-up:mute-version';

export function loadMuteVersion(): number {
    const value = Number(getScopedItem(MUTE_VERSION_KEY) ?? 0);
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function saveMuteVersion(version: number): void {
    try {
        setScopedItem(MUTE_VERSION_KEY, String(version));
    } catch {
        // Local rules still work when storage is unavailable.
    }
}

interface CanonicalMuteRule {
    id: string;
    terms: string[];
    match: MuteRule['match'];
    mode: MuteRule['mode'];
    enabled: boolean;
    scope: { kind: 'all' | 'folders'; folderIds: string[] };
}

function canonicalMuteRule(rule: MuteRule): CanonicalMuteRule {
    return {
        id: rule.id,
        terms: [...rule.terms],
        match: rule.match,
        mode: rule.mode,
        enabled: rule.enabled,
        scope:
            rule.scope.kind === 'folders'
                ? { kind: 'folders', folderIds: [...rule.scope.folderIds] }
                : { kind: 'all', folderIds: [] },
    };
}

function muteRulesEqual(left: readonly MuteRule[], right: readonly MuteRule[]): boolean {
    return JSON.stringify(left.map(canonicalMuteRule)) === JSON.stringify(right.map(canonicalMuteRule));
}

/** Client rules win only when the server has no version; otherwise differences need a visible choice. */
export function resolveMuteRules(
    local: MuteRule[],
    remote: MuteRulesResponse,
): { rules: MuteRule[]; conflict: boolean; pushLocal: boolean } {
    if (remote.version === 0 && local.length > 0) return { rules: local, conflict: false, pushLocal: true };
    if (local.length === 0) return { rules: remote.rules, conflict: false, pushLocal: false };
    if (muteRulesEqual(local, remote.rules)) return { rules: remote.rules, conflict: false, pushLocal: false };
    return { rules: local, conflict: true, pushLocal: false };
}

export async function fetchMuteRules(): Promise<MuteRulesResponse> {
    const response = await authedFetch('/interests/mutes');
    if (response.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (!response.ok) throw new Error(await errorMessage(response));
    return (await response.json()) as MuteRulesResponse;
}

export async function syncMuteRules(rules: MuteRule[], expectedVersion: number): Promise<MuteRulesResponse> {
    const response = await authedFetch('/interests/mutes', {
        method: 'PUT',
        body: JSON.stringify({ expectedVersion, rules }),
    });
    if (response.status === UNAUTHORIZED_STATUS) throw new AuthError();
    if (response.status === CONFLICT_STATUS)
        throw new MuteSyncConflict((await response.json()) as MuteSyncConflictBody);
    if (!response.ok) throw new Error(await errorMessage(response));
    return (await response.json()) as MuteRulesResponse;
}
