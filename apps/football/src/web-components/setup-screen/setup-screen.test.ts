// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { RULEBOOKS } from '../../core/index';
import type { LocalGameSetup } from '../../local-game/game-types';
import { DEFAULT_GAME_SETUP } from '../../local-game/game-types';
import './setup-screen';
import { SetupScreen } from './setup-screen';

function collectStarts(element: SetupScreen): LocalGameSetup[] {
    const events: LocalGameSetup[] = [];
    element.addEventListener('start-game', (event) => {
        events.push((event as CustomEvent<LocalGameSetup>).detail);
    });
    return events;
}

async function mount(): Promise<SetupScreen> {
    const element = document.createElement('fb-setup-screen') as SetupScreen;
    document.body.appendChild(element);
    await element.updateComplete;
    return element;
}

afterEach(() => {
    document.body.innerHTML = '';
});

describe('fb-setup-screen', () => {
    it('renders the default teams and one option per rulebook', async () => {
        const element = await mount();
        const away = element.shadowRoot!.querySelector<HTMLInputElement>('input[name="awayName"]')!;
        expect(away.value).toBe(DEFAULT_GAME_SETUP.awayName);
        expect(element.shadowRoot!.querySelectorAll('select[name="rulebookId"] option')).toHaveLength(
            Object.keys(RULEBOOKS).length,
        );
    });

    it('emits a score-mode setup from the form', async () => {
        const element = await mount();
        const events = collectStarts(element);
        element.shadowRoot!.querySelector<HTMLInputElement>('input[name="homeName"]')!.value = 'Eagles';
        element.shadowRoot!.querySelector<HTMLSelectElement>('select[name="receivingTeam"]')!.value = 'home';
        element.shadowRoot!.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(events).toHaveLength(1);
        expect(events[0]!).toMatchObject({ homeName: 'Eagles', receivingTeam: 'home', mode: 'score' });
    });

    it('emits a watch-mode setup with a seed from the watch button', async () => {
        const element = await mount();
        const events = collectStarts(element);
        element.shadowRoot!.querySelector<HTMLButtonElement>('button.secondary')!.click();
        expect(events).toHaveLength(1);
        expect(events[0]!.mode).toBe('watch');
        expect(typeof events[0]!.simSeed).toBe('number');
    });

    it('falls back to defaults when the team fields are empty', async () => {
        const element = await mount();
        const events = collectStarts(element);
        element.shadowRoot!.querySelector<HTMLInputElement>('input[name="homeName"]')!.value = '';
        element.shadowRoot!.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(events[0]!.homeName).toBe(DEFAULT_GAME_SETUP.homeName);
    });
});
