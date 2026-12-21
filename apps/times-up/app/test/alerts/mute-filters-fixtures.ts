/**
 * Shared harness for the mute-filters component suites: mount helper, sync
 * mock building blocks, storage cleanup, and the local/remote rule fixtures
 * the conflict tests fight over. Not a `.test.ts` file, so the runner does
 * not collect it as a suite.
 */
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/mute-filters-view/mute-filters-view';
import type { MuteFiltersView } from '../../src/web-components/mute-filters-view/mute-filters-view';
import type { MuteRule } from '../../src/services/filters/mute-rules';
import { removeScopedItem } from '../../src/services/account-scope';

export type { MuteFiltersView };

const TOKEN_TTL_SECONDS = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 20;
const TEST_DEADLINE_MS = 300000;

export function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + TEST_DEADLINE_MS;
    while (!done() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    expect(done()).to.equal(true);
}

export function clearMuteStorage(): void {
    removeScopedItem('times-up:mute-rules');
    removeScopedItem('times-up:mute-version');
    removeScopedItem('times-up:keyword-bundles:v1');
    localStorage.removeItem('times-up:mute-rules');
    localStorage.removeItem('times-up:mute-version');
    localStorage.removeItem('times-up:keyword-bundles:v1');
    localStorage.removeItem('times-up:keyword-preferences:v1');
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (
            key &&
            (key.includes(':mute-rules') ||
                key.includes(':mute-version') ||
                key.includes(':keyword-bundles') ||
                key.includes(':keyword-preferences'))
        ) {
            localStorage.removeItem(key);
        }
    }
}

/** Signed-in tokens, so scoped storage keys resolve to this account. */
export function seedTokens(): void {
    localStorage.setItem(
        'times-up.auth.tokens',
        JSON.stringify({
            access: 't',
            refresh: 'r',
            exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
        }),
    );
}

export function mountView(): MuteFiltersView {
    const view = document.createElement('mute-filters-view') as MuteFiltersView;
    document.body.appendChild(view);
    return view;
}

export const local: MuteRule[] = [
    { id: 'local', terms: ['local'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
];
export const remote: MuteRule[] = [
    { id: 'remote', terms: ['server'], match: 'either', mode: 'plain', enabled: true, scope: { kind: 'all' } },
];
