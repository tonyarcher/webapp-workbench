import '../test-setup';
import { expect } from '@esm-bundle/chai';
import type { Article } from '../../src/packages/core/types';
import {
    buildAskPrompt,
    chooseAskProvider,
    citedSources,
    MAX_SOURCE_CHARS,
    parseCitations,
    sourceText,
    toAskSources,
} from '../../src/services/local-ask/ask-local';

const OVER_CAP_CHARS = 50;

function article(overrides: Partial<Article> = {}): Article {
    return {
        id: 'a1',
        feedId: 'f1',
        guid: 'g1',
        title: 'Grid storage',
        published: 1,
        fetchedAt: 1,
        read: 0,
        starred: false,
        popularity: 0,
        hot: 0,
        ...overrides,
    };
}

describe('local ask', () => {
    it('prefers Chrome, then an enabled server, then nothing', () => {
        expect(chooseAskProvider(true, true)).to.equal('chrome');
        expect(chooseAskProvider(false, true)).to.equal('server');
        expect(chooseAskProvider(true, false)).to.equal('chrome');
        expect(chooseAskProvider(false, false)).to.equal('none');
    });

    it('strips tags, collapses whitespace, and caps the source text', () => {
        expect(sourceText(article({ content: '<p>Hello   <b>world</b></p>' }))).to.equal('Hello world');
        const long = sourceText(article({ content: 'x'.repeat(MAX_SOURCE_CHARS + OVER_CAP_CHARS) }));
        expect(long.length).to.be.at.most(MAX_SOURCE_CHARS);
        expect(long.endsWith('…')).to.equal(true);
    });

    it('numbers sources and skips empty bodies', () => {
        const sources = toAskSources(
            [
                article({ id: 'a1', title: 'First', content: 'One body', link: 'https://example.com/1' }),
                article({ id: 'a2', title: 'Empty', content: '' }),
                article({ id: 'a3', title: 'Third', summary: 'Three body' }),
            ],
            new Map([['f1', 'Feed One']]),
        );
        expect(sources.map((source) => source.index)).to.deep.equal([1, 2]);
        expect(sources.map((source) => source.articleId)).to.deep.equal(['a1', 'a3']);
        expect(sources[0]?.feedTitle).to.equal('Feed One');
    });

    it('puts the question and numbered sources in the prompt', () => {
        const prompt = buildAskPrompt('What about storage?', [
            { index: 1, articleId: 'a1', title: 'First', publishedAt: 1, text: 'One body' },
            { index: 2, articleId: 'a2', title: 'Second', publishedAt: 2, text: 'Two body' },
        ]);
        expect(prompt).to.contain('Question: What about storage?');
        expect(prompt).to.contain('[1] First');
        expect(prompt).to.contain('[2] Second');
    });

    it('keeps only valid, unique citations in source order', () => {
        expect(parseCitations('[2] and [1] and [2] and [9]', 2)).to.deep.equal([1, 2]);
        expect(parseCitations('no citations here', 2)).to.deep.equal([]);
    });

    it('maps citations back to their sources', () => {
        const sources = [
            { index: 1, articleId: 'a1', title: 'First', publishedAt: 1, text: 'One' },
            { index: 2, articleId: 'a2', title: 'Second', publishedAt: 2, text: 'Two' },
        ];
        expect(citedSources('See [2].', sources).map((source) => source.articleId)).to.deep.equal(['a2']);
    });
});
