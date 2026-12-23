import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { keyLinesPrompt, MAX_KEY_LINES, parseKeyLines, toRowHighlight } from '../../src/services/highlights/key-lines';

const EXTRA_LINES = 3;

const BODY =
    'Grid batteries got cheaper this year. Utilities signed long contracts for storage. ' +
    'The price of lithium fell sharply. Some projects still wait years for a grid connection.';

describe('key lines', () => {
    it('names the article and the verbatim requirement in the prompt', () => {
        const prompt = keyLinesPrompt('Storage', BODY);
        expect(prompt).to.contain('Article title: Storage');
        expect(prompt).to.contain(BODY);
        expect(prompt).to.contain('verbatim');
    });

    it('keeps verbatim lines only, dropping bullets, duplicates and inventions', () => {
        const response = [
            '- Utilities signed long contracts for storage.',
            '1. The price of lithium fell sharply.',
            'The price of lithium fell sharply.',
            'A sentence the model made up about batteries.',
            'short',
        ].join('\n');
        expect(parseKeyLines(response, BODY)).to.deep.equal([
            'Utilities signed long contracts for storage.',
            'The price of lithium fell sharply.',
        ]);
    });

    it('bounds the number of key lines', () => {
        const lines = Array.from({ length: MAX_KEY_LINES + EXTRA_LINES }, (_, i) => `Verbatim line number ${i} here.`);
        const body = lines.join(' ');
        const parsed = parseKeyLines(lines.join('\n'), body);
        expect(parsed).to.have.length(MAX_KEY_LINES);
    });

    it('maps lines onto the row highlight shape, or null when empty', () => {
        expect(toRowHighlight([])).to.equal(null);
        const row = toRowHighlight(['First line here.', 'Second line here.']);
        expect(row?.available).to.equal(true);
        expect(row?.excerpts.map((excerpt) => excerpt.text)).to.deep.equal(['First line here.', 'Second line here.']);
    });
});
