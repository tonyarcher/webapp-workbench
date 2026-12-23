import { expect } from '@esm-bundle/chai';
import {
    renderCritiqueSection,
    type CritiqueMode,
    type CritiqueSectionHost,
} from '../../src/web-components/article-view/content/critique/article-view-critique';

function host(overrides: Partial<CritiqueSectionHost> = {}): CritiqueSectionHost {
    return {
        critiqueOpen: false,
        critiqueLoading: false,
        critiqueMode: null,
        critiqueText: null,
        critiqueError: null,
        onCritique: async () => undefined,
        closeCritique: () => undefined,
        ...overrides,
    };
}

function section(value: CritiqueSectionHost): HTMLElement {
    return renderCritiqueSection(value)[0] as HTMLElement;
}

function buttons(value: CritiqueSectionHost): HTMLButtonElement[] {
    return [...section(value).querySelectorAll<HTMLButtonElement>('.critique-actions button')];
}

describe('critique section', () => {
    it('offers critique, for and against, and reports the clicked mode', async () => {
        const modes: CritiqueMode[] = [];
        const value = host({
            onCritique: async (mode) => {
                modes.push(mode);
            },
        });
        expect(buttons(value).map((button) => button.textContent)).to.deep.equal([
            'Critique',
            'Arguments for',
            'Arguments against',
        ]);
        buttons(value)[1]!.click();
        expect(modes).to.deep.equal(['for']);
        expect(section(value).querySelector('.critique-panel')).to.be.null;
    });

    it('shows a loading panel and disables the actions', () => {
        const value = host({ critiqueOpen: true, critiqueLoading: true, critiqueMode: 'critique' });
        expect(section(value).querySelector('[role="status"]')!.textContent).to.equal('Thinking…');
        expect(buttons(value).every((button) => button.disabled)).to.equal(true);
    });

    it('shows the model answer and dismisses it', () => {
        let dismissed = false;
        const value = host({
            critiqueOpen: true,
            critiqueMode: 'against',
            critiqueText: 'The evidence is thin.',
            closeCritique: () => (dismissed = true),
        });
        expect(section(value).querySelector('.critique-text')!.textContent).to.equal('The evidence is thin.');
        section(value).querySelector<HTMLButtonElement>('.critique-head button')!.click();
        expect(dismissed).to.equal(true);
    });

    it('shows a provider error as an alert', () => {
        const value = host({
            critiqueOpen: true,
            critiqueMode: 'critique',
            critiqueError: 'No AI provider could complete this request.',
        });
        expect(section(value).querySelector('[role="alert"]')!.textContent).to.equal(
            'No AI provider could complete this request.',
        );
    });
});
