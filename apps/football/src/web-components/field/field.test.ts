// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import type { Play, Situation } from '../../core/index';
import { GameStore } from '../../local-game/game-store';
import { DEFAULT_GAME_SETUP } from '../../local-game/game-types';
import './field';
import { FieldView } from './field';

const SITUATION: Situation = { down: 1, distance: 10, yardline100: 70, hash: 'middle', possession: 'home' };

function kickoffPlay(): Play {
    const store = new GameStore();
    store.startGame(DEFAULT_GAME_SETUP);
    store.recordEvent({
        type: 'play',
        input: { family: 'kickoff', touchback: true, snapClock: 720, deadClock: 720 },
    });
    return store.current()!.engine.plays.at(-1)!;
}

function fieldGoalPlay(): Play {
    const store = new GameStore();
    store.startGame(DEFAULT_GAME_SETUP);
    store.recordEvent({
        type: 'play',
        input: { family: 'kickoff', touchback: true, snapClock: 720, deadClock: 720 },
    });
    store.recordEvent({
        type: 'play',
        input: { family: 'field_goal', fieldGoalMade: true, snapClock: 700, deadClock: 690 },
    });
    return store.current()!.engine.plays.at(-1)!;
}

async function mount(props: Partial<FieldView>): Promise<FieldView> {
    const element = document.createElement('fb-field') as FieldView;
    Object.assign(element, props);
    document.body.appendChild(element);
    await element.updateComplete;
    return element;
}

afterEach(() => {
    document.body.innerHTML = '';
});

describe('fb-field', () => {
    it('renders nothing without a situation', async () => {
        const element = await mount({});
        expect(element.shadowRoot!.querySelector('svg')).toBeNull();
    });

    it('paints the field and the last play caption', async () => {
        const play = kickoffPlay();
        const element = await mount({ situation: SITUATION, lastPlay: play, homeName: 'Bears', awayName: 'Packers' });
        expect(element.shadowRoot!.querySelector('svg')).not.toBeNull();
        expect(element.shadowRoot!.querySelector('.play-call')!.textContent).not.toBe('Ball spotted');
    });

    it('ignores the same play twice and clears on null', async () => {
        const play = kickoffPlay();
        const element = await mount({ situation: SITUATION, lastPlay: play });
        const first = element.shadowRoot!.querySelector('svg')!.innerHTML;
        element.lastPlay = play;
        await element.updateComplete;
        expect(element.shadowRoot!.querySelector('svg')!.innerHTML).toBe(first);
        element.lastPlay = null;
        await element.updateComplete;
        expect(element.shadowRoot!.querySelector('.play-call')!.textContent).toBe('Ball spotted');
    });

    it('animates a field goal only when animations are on', async () => {
        const play = fieldGoalPlay();
        const animated = await mount({ situation: SITUATION, lastPlay: play });
        expect(animated.shadowRoot!.innerHTML).toContain('animateMotion');
        const still = await mount({ situation: SITUATION, lastPlay: play, animations: false });
        expect(still.shadowRoot!.innerHTML).not.toContain('animateMotion');
    });
});
