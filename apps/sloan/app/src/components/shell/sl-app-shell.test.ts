// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    hasSession: vi.fn(() => false),
    currentUsername: vi.fn((): string | null => null),
    logout: vi.fn(),
    startLogin: vi.fn(async () => {}),
    clear: vi.fn(),
}));

vi.mock('../../lib/api/auth', () => ({
    hasSession: mocks.hasSession,
    currentUsername: mocks.currentUsername,
    logout: mocks.logout,
    startLogin: mocks.startLogin,
}));

vi.mock('../../lib/api/queryClient', () => ({
    getQueryClient: () => ({ clear: mocks.clear }),
}));

import './sl-app-shell';
import { SlAppShell } from './sl-app-shell';

async function tick(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

async function mount(authed = true): Promise<SlAppShell> {
    mocks.hasSession.mockReturnValue(authed);
    mocks.currentUsername.mockReturnValue(authed ? 'alice' : null);
    const el = document.createElement('sl-app-shell') as SlAppShell;
    document.body.appendChild(el);
    await tick();
    return el;
}

beforeEach(() => {
    document.body.innerHTML = '';
    sessionStorage.clear();
    mocks.hasSession.mockReturnValue(false);
    mocks.currentUsername.mockReturnValue(null);
    mocks.startLogin.mockResolvedValue(undefined);
    vi.restoreAllMocks();
});

describe('sl-app-shell', () => {
    it('picks up a sign-in error left by the callback and clears it', async () => {
        sessionStorage.setItem('sl.auth.error', 'Sign-in was refused');
        const el = await mount();

        expect(el.authError).toBe('Sign-in was refused');
        expect(sessionStorage.getItem('sl.auth.error')).toBeNull();
    });

    it('marks only the current route active', async () => {
        const el = await mount();
        el.route = { kind: 'orders' };
        await tick();

        const active = [...(el.shadowRoot?.querySelectorAll('.nav-link') ?? [])]
            .filter((node) => node.classList.contains('active'))
            .map((node) => node.textContent.trim());
        expect(active).toEqual(['Orders']);
    });
});
