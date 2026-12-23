import { expect } from '@esm-bundle/chai';
import {
    ARGUMENT_SIDES,
    MAX_CRITIQUE_BODY_CHARS,
    argumentRequest,
    critiqueRequest,
} from '../../src/packages/ai/critique-prompt';

const TITLE = 'A considered story';
const BODY = 'The article body.';

describe('critique prompts', () => {
    it('asks for a structured critique with the article attached', () => {
        const { prompt, system } = critiqueRequest(TITLE, BODY);
        expect(prompt).to.contain(TITLE);
        expect(prompt).to.contain(BODY);
        expect(prompt).to.contain('Central claim');
        expect(prompt).to.contain('Missing context');
        expect(system).to.contain('never invent facts');
    });

    it('truncates a very long body once', () => {
        const long = 'x'.repeat(MAX_CRITIQUE_BODY_CHARS * 2);
        const { prompt } = critiqueRequest(TITLE, long);
        expect(prompt).to.contain('[truncated]');
        expect(prompt.length).to.be.lessThan(long.length);
    });

    it('names the requested side and asks to separate fact from inference', () => {
        for (const side of ARGUMENT_SIDES) {
            const { prompt, system } = argumentRequest(side, TITLE, BODY);
            expect(prompt).to.contain(side.toUpperCase());
            expect(prompt).to.contain('established fact or on inference');
            expect(prompt).to.contain('Do not invent citations');
            expect(system).to.contain('never invent facts');
        }
    });
});
