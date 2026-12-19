// The command palette dialog in a real DOM: open, filter, run, close.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/command-palette/command-palette';
import type { CommandPalette } from '../../src/web-components/command-palette/command-palette';
import type { Command } from '../../src/services/reading/commands';

const EXPECTED_OPTION_COUNT = 3;

const makeCommands = (runs: string[]): Command[] => [
    { id: 'all', title: 'All articles', group: 'go', hint: 'Go', run: () => runs.push('all') },
    { id: 'star', title: 'Star current article', group: 'act', hint: 'Act', run: () => runs.push('star') },
    { id: 'cards', title: 'Cards view', group: 'act', hint: 'Act', run: () => runs.push('cards') },
];

function input(el: CommandPalette): HTMLInputElement {
    return el.shadowRoot!.querySelector('input')!;
}

function options(el: CommandPalette): HTMLElement[] {
    return Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]'));
}

async function mount(runs: string[]): Promise<CommandPalette> {
    const el = document.createElement('command-palette') as CommandPalette;
    el.commands = makeCommands(runs);
    el.open = true;
    document.body.append(el);
    await el.updateComplete;
    return el;
}

describe('command-palette', () => {
    let el: CommandPalette | undefined;

    afterEach(async () => {
        if (el) {
            el.open = false;
            await el.updateComplete;
            el.remove();
            el = undefined;
        }
    });

    it('opens a labelled dialog and focuses the query', async () => {
        el = await mount([]);
        const dialog = el.shadowRoot!.querySelector('dialog')!;
        expect(dialog.open).to.equal(true);
        expect(dialog.matches(':modal')).to.equal(true);
        expect(dialog.getAttribute('aria-label')).to.equal('Command palette');
        expect(el.shadowRoot!.activeElement).to.equal(input(el));
        expect(options(el).length).to.equal(EXPECTED_OPTION_COUNT);
    });
});
