import { appConfig, resolveIdentityBase } from '../workbench/config';

export interface SiloFeedback {
    kind: 'topic' | 'source';
    key: string;
    action: 'more' | 'less' | 'mute' | 'open' | 'dismiss';
}

const FEEDBACK_TIMEOUT_MS = 10_000;

function siloBase(): string {
    const origin =
        typeof location === 'undefined' ? '' : resolveIdentityBase(appConfig().identityBase, location.origin);
    try {
        return new URL(origin).origin + '/silo/api';
    } catch {
        return '/silo/api';
    }
}

export async function sendSiloFeedback(
    userId: string,
    token: string,
    feedback: SiloFeedback,
    fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
    try {
        const response = await fetchImpl(
            `${siloBase()}/internal/users/${encodeURIComponent(userId)}/interest-feedback`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Silo-Token': token,
                    'X-Api-Version': '1',
                },
                body: JSON.stringify({ kind: feedback.kind, key: feedback.key, action: feedback.action }),
                signal: AbortSignal.timeout(FEEDBACK_TIMEOUT_MS),
            },
        );
        return response.ok;
    } catch {
        return false;
    }
}
