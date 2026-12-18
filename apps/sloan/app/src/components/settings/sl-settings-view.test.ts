// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api/auth', () => ({
    getAccessToken: vi.fn(async () => 'test-token' as string | null),
    refreshTokens: vi.fn(async () => null as string | null),
}));

import './sl-settings-view';
import type { SlSettingsView } from './sl-settings-view';
import { getQueryClient } from '../../lib/api/queryClient';

const FLUSH_TICKS = 8;
const SERVER_ERROR_STATUS = 500;

const CONFIG = {
    startingCashCents: 123400,
    startDate: Date.parse('2024-01-01'),
    provider: 'yahoo',
    quoteDelayMinutes: 15,
    commissionCentsPerTrade: 0,
};

const SUBMIT = {
    startingCashCents: 200000,
    startDate: Date.parse('2024-01-01'),
    provider: 'yahoo',
    quoteDelayMinutes: 15,
    commissionCentsPerTrade: 0,
};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function settled(): Promise<void> {
    for (let i = 0; i < FLUSH_TICKS; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function cashInput(el: SlSettingsView): HTMLInputElement | null {
    return el.shadowRoot?.querySelector('sl-settings-form')?.shadowRoot?.querySelector('#cash') ?? null;
}

describe('sl-settings-view', () => {
    beforeEach(() => {
        getQueryClient().clear();
        vi.unstubAllGlobals();
    });

    it('loads config into the form and saves on submit', async () => {
        let savedCash = CONFIG.startingCashCents;
        const calls: Array<{ method: string; body: unknown }> = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (_url: string, init?: RequestInit) => {
                if (init?.method === 'PUT') {
                    const body = JSON.parse(init.body as string) as { startingCashCents: number };
                    savedCash = body.startingCashCents;
                    calls.push({ method: 'PUT', body });
                    return jsonResponse({ ...CONFIG, startingCashCents: savedCash });
                }
                return jsonResponse({ ...CONFIG, startingCashCents: savedCash });
            }),
        );
        const el = document.createElement('sl-settings-view') as SlSettingsView;
        document.body.appendChild(el);
        await settled();
        expect(cashInput(el)?.value).toBe('1234');

        const form = el.shadowRoot?.querySelector('sl-settings-form');
        expect(form).not.toBeNull();
        form?.dispatchEvent(new CustomEvent('sl-config-submit', { detail: SUBMIT, bubbles: true, composed: true }));
        await settled();
        expect(calls.length).toBe(1);
        expect(calls[0]?.body).toMatchObject({ startingCashCents: 200000 });
        expect(el.shadowRoot?.textContent).toContain('Configuration saved.');
        expect(cashInput(el)?.value).toBe('2000');
        el.remove();
    });

    it('shows save errors without the success message', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (_url: string, init?: RequestInit) => {
                if (init?.method === 'PUT') return jsonResponse({ error: 'boom' }, SERVER_ERROR_STATUS);
                return jsonResponse(CONFIG);
            }),
        );
        const el = document.createElement('sl-settings-view') as SlSettingsView;
        document.body.appendChild(el);
        await settled();
        el.shadowRoot
            ?.querySelector('sl-settings-form')
            ?.dispatchEvent(new CustomEvent('sl-config-submit', { detail: SUBMIT, bubbles: true, composed: true }));
        await settled();
        expect(el.shadowRoot?.textContent).toContain('boom');
        expect(el.shadowRoot?.textContent).not.toContain('Configuration saved.');
        el.remove();
    });

    it('keeps the success message when the post-save refresh fails', async () => {
        const priorDefaults = getQueryClient().getDefaultOptions();
        getQueryClient().setDefaultOptions({ queries: { retry: false } });
        try {
            let gets = 0;
            vi.stubGlobal(
                'fetch',
                vi.fn(async (_url: string, init?: RequestInit) => {
                    if (init?.method === 'PUT') return jsonResponse(SUBMIT);
                    gets += 1;
                    if (gets > 1) return jsonResponse({ error: 'stale' }, SERVER_ERROR_STATUS);
                    return jsonResponse(CONFIG);
                }),
            );
            const el = document.createElement('sl-settings-view') as SlSettingsView;
            document.body.appendChild(el);
            await settled();
            el.shadowRoot
                ?.querySelector('sl-settings-form')
                ?.dispatchEvent(new CustomEvent('sl-config-submit', { detail: SUBMIT, bubbles: true, composed: true }));
            await settled();
            expect(el.shadowRoot?.textContent).toContain('Configuration saved.');
            expect(el.shadowRoot?.textContent).toContain('stale');
            expect(el.busy).toBe(false);
            el.remove();
        } finally {
            getQueryClient().setDefaultOptions(priorDefaults);
        }
    });

    it('shows the message when the config cannot be loaded', async () => {
        const priorDefaults = getQueryClient().getDefaultOptions();
        getQueryClient().setDefaultOptions({ queries: { retry: false } });
        try {
            vi.stubGlobal(
                'fetch',
                vi.fn(async () => new Response(JSON.stringify({ error: 'config unavailable' }), { status: 500 })),
            );
            const el = document.createElement('sl-settings-view') as SlSettingsView;
            document.body.appendChild(el);
            await settled();

            expect(el.error).toBe('config unavailable');
            el.remove();
        } finally {
            getQueryClient().setDefaultOptions(priorDefaults);
        }
    });

    it('stringifies a load rejection that is not an Error', async () => {
        const priorDefaults = getQueryClient().getDefaultOptions();
        getQueryClient().setDefaultOptions({ queries: { retry: false } });
        try {
            vi.stubGlobal(
                'fetch',
                vi.fn(async () => {
                    throw 'bare string';
                }),
            );
            const el = document.createElement('sl-settings-view') as SlSettingsView;
            document.body.appendChild(el);
            await settled();

            expect(el.error).toBe('bare string');
            el.remove();
        } finally {
            getQueryClient().setDefaultOptions(priorDefaults);
        }
    });

    it('keeps a save failure visible and unlocks the form', async () => {
        const priorDefaults = getQueryClient().getDefaultOptions();
        getQueryClient().setDefaultOptions({ queries: { retry: false } });
        try {
            vi.stubGlobal(
                'fetch',
                vi.fn(async (_url: string, init?: RequestInit) => {
                    if (init?.method === 'PUT') {
                        return new Response(JSON.stringify({ error: 'save rejected' }), { status: 422 });
                    }
                    return jsonResponse(CONFIG);
                }),
            );
            const el = document.createElement('sl-settings-view') as SlSettingsView;
            document.body.appendChild(el);
            await settled();

            el.shadowRoot
                ?.querySelector('sl-settings-form')
                ?.dispatchEvent(new CustomEvent('sl-config-submit', { detail: SUBMIT, bubbles: true, composed: true }));
            await settled();

            expect(el.error).toBe('save rejected');
            expect(el.busy).toBe(false);
            expect(el.saved).toBe(false);
            el.remove();
        } finally {
            getQueryClient().setDefaultOptions(priorDefaults);
        }
    });

    it('ignores a submit that arrives while a save is running', async () => {
        const priorDefaults = getQueryClient().getDefaultOptions();
        getQueryClient().setDefaultOptions({ queries: { retry: false } });
        try {
            let puts = 0;
            let releasePut: (() => void) | undefined;
            const putGate = new Promise<void>((resolve) => {
                releasePut = resolve;
            });
            vi.stubGlobal(
                'fetch',
                vi.fn(async (_url: string, init?: RequestInit) => {
                    if (init?.method === 'PUT') {
                        puts += 1;
                        await putGate;
                        return jsonResponse(SUBMIT);
                    }
                    return jsonResponse(CONFIG);
                }),
            );
            const el = document.createElement('sl-settings-view') as SlSettingsView;
            document.body.appendChild(el);
            await settled();

            const form = el.shadowRoot?.querySelector('sl-settings-form');
            form?.dispatchEvent(new CustomEvent('sl-config-submit', { detail: SUBMIT, bubbles: true, composed: true }));
            el.busy = true;
            form?.dispatchEvent(new CustomEvent('sl-config-submit', { detail: SUBMIT, bubbles: true, composed: true }));
            releasePut?.();
            await settled();

            expect(puts).toBe(1);
            el.remove();
        } finally {
            getQueryClient().setDefaultOptions(priorDefaults);
        }
    });
});
