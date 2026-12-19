// @vitest-environment jsdom
import { LitElement } from 'lit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startRun } from '../../core/game';
import type { Mode, RunState, SpeciesId } from '../../core/types';
import { CwAppShell } from './app-shell';

const TEST_SEED = 7;
const DEAD_RUN_SCORE = 42;

async function settle(element: CwAppShell): Promise<void> {
    await element.updateComplete;
    for (let pass = 0; pass < 2; pass += 1) {
        const child = element.renderRoot.querySelector('cw-game-screen, cw-start-screen, cw-field-guide');
        if (child instanceof LitElement) await child.updateComplete;
        await Promise.resolve();
    }
}

async function mount(): Promise<CwAppShell> {
    const element = new CwAppShell();
    document.body.appendChild(element);
    await settle(element);
    return element;
}

function start(element: CwAppShell, mode: Mode, speciesId: SpeciesId = 'walleye'): void {
    const menu = element.renderRoot.querySelector('cw-start-screen');
    menu?.dispatchEvent(
        new CustomEvent('start-run', {
            detail: { mode, speciesId },
            bubbles: true,
            composed: true,
        }),
    );
}

beforeEach(() => {
    document.body.innerHTML = '';
    window.localStorage.clear();
    vi.restoreAllMocks();
});

describe('app shell', () => {
    it('moves from the menu into a practice game', async () => {
        const element = await mount();
        expect(element.renderRoot.querySelector('cw-start-screen')).not.toBeNull();
        start(element, 'practice', 'mackinaw');
        await settle(element);
        expect(element.renderRoot.querySelector('cw-game-screen')).not.toBeNull();
        expect(element.renderRoot.querySelector('cw-start-screen')).toBeNull();
    });

    it('does not save a practice run as the points high score', async () => {
        const element = await mount();
        start(element, 'practice');
        await settle(element);
        const internals = element as unknown as { run: RunState };
        internals.run = { ...startRun('practice', 'walleye', TEST_SEED), phase: 'dead', score: DEAD_RUN_SCORE };
        element.renderRoot
            .querySelector('cw-game-screen')
            ?.dispatchEvent(new CustomEvent('continue-run', { bubbles: true, composed: true }));
        await settle(element);
        expect(window.localStorage.getItem('coldwater:high-score:v1')).toBeNull();
    });

    it('stops its clock when disconnected', async () => {
        const element = await mount();
        const clear = vi.spyOn(globalThis, 'clearInterval');
        start(element, 'points');
        await settle(element);
        element.remove();
        expect(clear).toHaveBeenCalled();
    });
});
