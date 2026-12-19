// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { startRun } from '../../core/game';
import { CwGameScreen } from './game-screen';

const TEST_SEED = 7;

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('game screen', () => {
    it('renders the current encounter and actions', async () => {
        const element = new CwGameScreen();
        element.run = { ...startRun('practice', 'walleye', TEST_SEED), encounterId: 'chub' };
        document.body.appendChild(element);
        await element.updateComplete;
        expect(element.renderRoot.querySelector('h1')?.textContent).toBe('Walleye');
        expect(element.renderRoot.querySelectorAll('.action').length).toBeGreaterThan(0);
        element.remove();
    });
});
