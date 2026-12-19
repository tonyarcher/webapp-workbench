// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CwStartScreen } from './start-screen';

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('start screen', () => {
    it('shows the title and mode choices', async () => {
        const element = new CwStartScreen();
        document.body.appendChild(element);
        await element.updateComplete;
        expect(element.renderRoot.querySelector('h1')?.textContent).toBe('Coldwater');
        const modes = Array.from(element.renderRoot.querySelectorAll('.mode-card'));
        expect(modes.length).toBe(2);
        element.remove();
    });
});
