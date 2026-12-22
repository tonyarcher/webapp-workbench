// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { GameStore } from '../../local-game/game-store';
import { clearGameState } from '../../local-game/save-state';
import { DEFAULT_GAME_SETUP } from '../../local-game/game-types';
import './app-shell';
import { AppShell } from './app-shell';

const SETTLE_ATTEMPTS = 50;

async function settle(element: AppShell): Promise<void> {
    for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt += 1) {
        await element.updateComplete;
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (element.shadowRoot?.querySelector('fb-setup-screen')) return;
    }
    await element.updateComplete;
}

async function mount(): Promise<AppShell> {
    await clearGameState();
    const element = document.createElement('fb-app-shell') as AppShell;
    document.body.appendChild(element);
    await settle(element);
    return element;
}

afterEach(() => {
    document.body.innerHTML = '';
});

describe('fb-app-shell', () => {
    it('shows the setup screen once hydrate resolves', async () => {
        const element = await mount();
        expect(element.shadowRoot!.querySelector('fb-setup-screen')).not.toBeNull();
        expect(element.shadowRoot!.querySelector('fb-game-shell')).toBeNull();
    });

    it('swaps to the game shell when a game starts', async () => {
        const element = await mount();
        const setup = element.shadowRoot!.querySelector('fb-setup-screen')!;
        setup.dispatchEvent(
            new CustomEvent('start-game', { detail: DEFAULT_GAME_SETUP, bubbles: true, composed: true }),
        );
        await settle(element);
        expect(element.shadowRoot!.querySelector('fb-game-shell')).not.toBeNull();
        expect(element.shadowRoot!.querySelector('h1.visually-hidden')!.textContent).toBe('Football scorekeeping');
    });

    it('unsubscribes on disconnect', async () => {
        const element = await mount();
        const internals = element as unknown as { store: GameStore; game: unknown };
        element.remove();
        internals.store.startGame(DEFAULT_GAME_SETUP);
        expect(internals.game).toBeNull();
    });
});
