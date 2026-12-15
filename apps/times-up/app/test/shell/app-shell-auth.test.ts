import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { DEFAULT_VIEWS_ORDER, loadViewsOrder, moveViewKey, saveViewsOrder } from '../../src/services/views-order';
import {
    type AppShellAuthHost,
    hasPersistentLocalClearFailure,
    recoverLocalDataClear,
    resyncSettingsAfterAccountSwitch,
} from '../../src/web-components/app-shell/app-shell-auth';

describe('local data clear recovery', () => {
    it('retries a blocked clear after reload and removes the persistent flag', async () => {
        const original = globalThis.BroadcastChannel;
        Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
        localStorage.setItem('times-up.local-data-clear-failed', '1');
        const host = { localDataClearFailed: true, authError: 'blocked' } as AppShellAuthHost;
        try {
            expect(hasPersistentLocalClearFailure()).to.equal(true);
            await recoverLocalDataClear(host);
            expect(host.localDataClearFailed).to.equal(false);
            expect(host.authError).to.equal('');
            expect(hasPersistentLocalClearFailure()).to.equal(false);
        } finally {
            localStorage.removeItem('times-up.local-data-clear-failed');
            Object.defineProperty(globalThis, 'BroadcastChannel', { value: original, configurable: true });
        }
    });
});

const MS_PER_SECOND = 1000;
const TOKEN_TTL_SECONDS = 600;
const FLUSH_ROUNDS = 5;

describe('settings resync on account switch (#243)', () => {
    const VIEWS_KEY = 'times-up:views-order';

    function fakeJwt(expSeconds: number): string {
        const b64 = (value: unknown) => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_');
        return `${b64({ alg: 'RS256' })}.${b64({ exp: expSeconds })}.sig`;
    }

    function seedSession(): void {
        const exp = Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS;
        localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: fakeJwt(exp), refresh: 'r1', exp }));
    }

    async function flush(): Promise<void> {
        for (let i = 0; i < FLUSH_ROUNDS; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    it('clears the previous account settings then pulls the new account map', async () => {
        seedSession();
        localStorage.setItem(VIEWS_KEY, JSON.stringify(['old-account-view']));
        const originalFetch = globalThis.fetch;
        const urls: string[] = [];
        globalThis.fetch = (async (input: unknown) => {
            urls.push(String(input));
            return new Response(JSON.stringify({ settings: { 'views-order': ['today', 'all'] } }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }) as typeof fetch;
        try {
            resyncSettingsAfterAccountSwitch({ authed: true } as AppShellAuthHost);
            await flush();
            expect(urls.some((u) => u.includes('/settings'))).to.equal(true);
            const saved = loadViewsOrder();
            expect(saved).to.include('today');
            expect(saved).to.not.include('old-account-view');
        } finally {
            globalThis.fetch = originalFetch;
            localStorage.clear();
        }
    });

    it('clears without pulling when signed out', async () => {
        localStorage.setItem(VIEWS_KEY, JSON.stringify(['old-account-view']));
        const originalFetch = globalThis.fetch;
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return new Response('{}', { status: 200 });
        }) as typeof fetch;
        try {
            resyncSettingsAfterAccountSwitch({ authed: false } as AppShellAuthHost);
            await flush();
            expect(localStorage.getItem(VIEWS_KEY)).to.equal(null);
            expect(calls).to.equal(0);
        } finally {
            globalThis.fetch = originalFetch;
            localStorage.removeItem(VIEWS_KEY);
        }
    });

    it('signed-out resync keeps the active account cached order (#217)', () => {
        seedSession();
        const custom = moveViewKey(DEFAULT_VIEWS_ORDER, 'ask', 'all', 'before');
        saveViewsOrder(custom);
        localStorage.setItem(VIEWS_KEY, JSON.stringify(['stale-legacy']));
        resyncSettingsAfterAccountSwitch({ authed: false } as AppShellAuthHost);
        expect(localStorage.getItem(VIEWS_KEY)).to.equal(null);
        expect(loadViewsOrder()).to.deep.equal(custom);
        localStorage.clear();
    });
});
