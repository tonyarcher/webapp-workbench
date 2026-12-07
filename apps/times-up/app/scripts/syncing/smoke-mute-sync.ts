// R19 client sync: version headers, optimistic writes, and explicit conflicts.
import { API_VERSION_HEADER } from '../../src/services/api/api-client';
import {
    loadMuteVersion,
    resolveMuteRules,
    saveMuteVersion,
    syncMuteRules,
    MuteSyncConflict,
} from '../../src/services/syncing/mute-sync';
import type { MuteRule } from '../../src/services/filters/mute-rules';
import { assert } from '../smoke-assert';

const CONFLICT_SERVER_VERSION = 6;
const SYNCED_MUTE_VERSION = 5;
const LOCAL_MUTE_VERSION = 4;
const TOKEN_TTL_SECONDS = 3600;
const MS_PER_SECOND = 1000;

if (typeof localStorage === 'undefined') {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>)['localStorage'] = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, String(value)),
        removeItem: (key: string) => void store.delete(key),
        clear: () => store.clear(),
    };
}
localStorage.setItem(
    'times-up.auth.tokens',
    JSON.stringify({ access: 't', refresh: 'r', exp: Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS }),
);
const local: MuteRule[] = [
    { id: 'r1', terms: ['local'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
];
const remote: MuteRule[] = [
    { id: 'r2', terms: ['server'], match: 'either', mode: 'plain', enabled: true, scope: { kind: 'all' } },
];
assert(resolveMuteRules(local, { version: 0, rules: [] }).pushLocal, 'local rules seed an empty server');
assert(
    resolveMuteRules([], { version: 2, rules: remote }).rules[0] === remote[0],
    'an empty client adopts server rules',
);
assert(resolveMuteRules(local, { version: 2, rules: remote }).conflict, 'different rules require a visible choice');
const sameShape: MuteRule[] = [
    { id: 'r1', terms: ['local'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
];
const sameDifferentOrder = [
    { enabled: true, id: 'r1', match: 'title', mode: 'plain', scope: { kind: 'all' }, terms: ['local'] },
] as unknown as MuteRule[];
assert(
    !resolveMuteRules(sameShape, { version: 2, rules: sameDifferentOrder }).conflict,
    'semantically equal rules do not conflict',
);
const serverAllWithFolderIds = [
    { id: 'r1', terms: ['local'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all', folderIds: [] } },
] as unknown as MuteRule[];
assert(
    !resolveMuteRules(sameShape, { version: 2, rules: serverAllWithFolderIds }).conflict,
    'all-scope folderIds shape does not conflict',
);
saveMuteVersion(LOCAL_MUTE_VERSION);
assert(loadMuteVersion() === LOCAL_MUTE_VERSION, 'sync version persists locally');

const originalFetch = globalThis.fetch;
const calls: Array<{ method: string; version: string | null; body: string | null }> = [];
globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
        method: init?.method ?? 'GET',
        version: (init?.headers as Record<string, string> | undefined)?.[API_VERSION_HEADER] ?? null,
        body: typeof init?.body === 'string' ? init.body : null,
    });
    return new Response(JSON.stringify({ version: 5, rules: remote }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
};
try {
    const response = await syncMuteRules(local, LOCAL_MUTE_VERSION);
    assert(response.version === SYNCED_MUTE_VERSION && calls[0]?.method === 'PUT', 'sync writes the expected version');
    assert(calls[0]?.version === '1', 'mute sync sends the API version');
    assert(
        calls[0]?.body === JSON.stringify({ expectedVersion: 4, rules: local }),
        'sync sends local rules and version',
    );
    globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: 'mute rules changed', version: 6, rules: remote }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
        });
    let conflict: MuteSyncConflict | null = null;
    try {
        await syncMuteRules(local, SYNCED_MUTE_VERSION);
    } catch (err) {
        if (err instanceof MuteSyncConflict) conflict = err;
    }
    assert(
        conflict?.version === CONFLICT_SERVER_VERSION && conflict.rules[0]?.id === remote[0]?.id,
        'conflicts carry current server rules',
    );
} finally {
    globalThis.fetch = originalFetch;
    localStorage.removeItem('times-up.auth.tokens');
    localStorage.removeItem('times-up:mute-version');
}

console.log('ok: mute sync versions and conflicts');
