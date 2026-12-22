// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseClock } from '../../core/index';
import { GameStore } from '../../local-game/game-store';
import { DEFAULT_GAME_SETUP } from '../../local-game/game-types';
import './game-shell';
import { GameShell } from './game-shell';

async function mount(setup = DEFAULT_GAME_SETUP): Promise<{ element: GameShell; store: GameStore }> {
    const store = new GameStore();
    store.startGame(setup);
    const element = document.createElement('fb-game-shell') as GameShell;
    element.store = store;
    element.game = store.current()!;
    document.body.appendChild(element);
    await element.updateComplete;
    return { element, store };
}

async function refresh(element: GameShell, store: GameStore): Promise<void> {
    element.game = store.current()!;
    await element.updateComplete;
}

function button(element: GameShell, label: string): HTMLButtonElement {
    const found = [...element.shadowRoot!.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
    );
    if (!found) throw new Error('no button ' + label);
    return found;
}

function fields(element: GameShell): HTMLInputElement[] {
    return [...element.shadowRoot!.querySelectorAll<HTMLInputElement>('.fields input')];
}

function lastPlay(store: GameStore) {
    return store.current()!.engine.plays.at(-1)!;
}

// Penalty, two timeouts, and the period end.
const RECORDED_EVENTS = 4;
const SNAP_CLOCK_SECONDS = parseClock('11:30')!;
const DEAD_CLOCK_SECONDS = parseClock('11:00')!;
const RUSH_YARDS = 7;
const ONE_TACKLER = 1;

afterEach(() => {
    document.body.innerHTML = '';
});

describe('fb-game-shell', () => {
    it('renders the scorebug, field and kickoff pad', async () => {
        const { element } = await mount();
        expect(element.shadowRoot!.querySelector('header.bug')).not.toBeNull();
        expect(element.shadowRoot!.querySelector('fb-field')).not.toBeNull();
        expect(element.shadowRoot!.querySelector('.flags')!.textContent).toContain('kickoff');
        expect(() => button(element, 'Kickoff TB')).not.toThrow();
    });

    it('records a kickoff and then shows the scrimmage pad', async () => {
        const { element, store } = await mount();
        button(element, 'Kickoff TB').click();
        expect(store.current()!.historyIndex).toBe(1);
        await refresh(element, store);
        expect(() => button(element, 'Run')).not.toThrow();
    });

    it('feeds snap, dead, yards and tackler inputs into the play', async () => {
        const { element, store } = await mount();
        button(element, 'Kickoff TB').click();
        await refresh(element, store);
        const jersey = store.current()!.engine.home.roster[0]!.jersey;
        const snap = fields(element)[0]!;
        const dead = fields(element)[1]!;
        const yards = fields(element)[2]!;
        const tackler = fields(element)[3]!;
        snap.value = '11:30';
        snap.dispatchEvent(new Event('input'));
        dead.value = '11:00';
        dead.dispatchEvent(new Event('input'));
        yards.value = String(RUSH_YARDS);
        yards.dispatchEvent(new Event('input'));
        tackler.value = String(jersey);
        tackler.dispatchEvent(new Event('input'));
        button(element, 'Run').click();
        const play = lastPlay(store);
        expect(play.clock.snap).toBe(SNAP_CLOCK_SECONDS);
        expect(play.clock.dead).toBe(DEAD_CLOCK_SECONDS);
        expect(play.result.yards).toBe(RUSH_YARDS);
        expect(play.tacklers).toHaveLength(ONE_TACKLER);
    });

    it('drops an unknown or invalid tackler jersey', async () => {
        const { element, store } = await mount();
        button(element, 'Kickoff TB').click();
        await refresh(element, store);
        const tackler = fields(element)[3]!;
        for (const value of ['abc', '0', '9999']) {
            tackler.value = value;
            tackler.dispatchEvent(new Event('input'));
            button(element, 'Run').click();
            expect(lastPlay(store).tacklers).toEqual([]);
            await refresh(element, store);
        }
    });

    it('falls back to the engine clock when the snap text is not a clock', async () => {
        const { element, store } = await mount();
        button(element, 'Kickoff TB').click();
        await refresh(element, store);
        const fallback = store.current()!.engine.clock.gameClockSeconds;
        const snap = fields(element)[0]!;
        snap.value = 'nonsense';
        snap.dispatchEvent(new Event('input'));
        button(element, 'Run').click();
        expect(lastPlay(store).clock.snap).toBe(fallback);
    });

    it('records penalties, timeouts and the period end', async () => {
        const { element, store } = await mount();
        button(element, 'Penalty vs offense').click();
        button(element, 'Timeout home').click();
        button(element, 'Timeout away').click();
        button(element, 'Period end').click();
        expect(store.current()!.historyIndex).toBe(RECORDED_EVENTS);
    });

    it('undoes, redoes and starts a new game from the toolbar', async () => {
        const { element, store } = await mount();
        button(element, 'Kickoff TB').click();
        await refresh(element, store);
        button(element, 'Undo').click();
        expect(store.current()!.historyIndex).toBe(0);
        await refresh(element, store);
        button(element, 'Redo').click();
        expect(store.current()!.historyIndex).toBe(1);
        button(element, 'New game').click();
        expect(store.current()).toBeNull();
    });

    it('renders watch mode without the scorekeeper fields', async () => {
        const store = new GameStore();
        store.startGame({ ...DEFAULT_GAME_SETUP, mode: 'watch', simSeed: 1 });
        // A history entry keeps the auto-started watch loop out of the test.
        store.recordEvent({
            type: 'play',
            input: { family: 'kickoff', touchback: true, snapClock: 720, deadClock: 720 },
        });
        const element = document.createElement('fb-game-shell') as GameShell;
        element.store = store;
        element.game = store.current()!;
        document.body.appendChild(element);
        await element.updateComplete;
        expect(element.shadowRoot!.querySelector('.sim-transport')).not.toBeNull();
        expect(element.shadowRoot!.querySelector('.fields')).toBeNull();
        expect(element.shadowRoot!.querySelector('.sim-badge')!.textContent).toBe('PAUSED');
        const padButtons = [...element.shadowRoot!.querySelectorAll<HTMLButtonElement>('.pad button')];
        expect(padButtons.every((candidate) => candidate.disabled)).toBe(true);
        const speed = element.shadowRoot!.querySelector<HTMLSelectElement>('select')!;
        speed.value = '2';
        speed.dispatchEvent(new Event('change'));
        const animations = element.shadowRoot!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        animations.checked = false;
        animations.dispatchEvent(new Event('change'));
        await element.updateComplete;
        element.remove();
        expect(element.isConnected).toBe(false);
    });
});
