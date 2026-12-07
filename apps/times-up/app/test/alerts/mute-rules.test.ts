import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { isMutedArticle, previewMutedArticles, type MuteRule } from '../../src/services/filters/mute-rules';
import type { Article } from '../../src/packages/core/types';

function article(overrides: Partial<Article> = {}): Article {
    return {
        id: 'a1',
        feedId: 'f1',
        guid: 'g1',
        title: 'Hello world',
        link: 'https://news.example.com/story',
        author: 'Jane Doe',
        summary: '',
        content: '',
        published: 1,
        fetchedAt: 1,
        read: 0,
        starred: false,
        popularity: 0,
        hot: 0,
        ...overrides,
    };
}

function rule(overrides: Partial<MuteRule> = {}): MuteRule {
    return {
        id: 'r1',
        terms: ['hello'],
        match: 'title',
        mode: 'plain',
        enabled: true,
        scope: { kind: 'all' },
        ...overrides,
    };
}

describe('mute-rules matching', () => {
    it('matches author and domain targets', () => {
        expect(isMutedArticle(article(), [rule({ match: 'author', terms: ['jane'] })])).to.equal(true);
        expect(isMutedArticle(article(), [rule({ match: 'author', terms: ['john'] })])).to.equal(false);
        expect(isMutedArticle(article(), [rule({ match: 'domain', terms: ['example.com'] })])).to.equal(true);
        expect(isMutedArticle(article(), [rule({ match: 'domain', terms: ['other.com'] })])).to.equal(false);
    });

    it('supports glob pattern mode', () => {
        expect(
            isMutedArticle(article({ title: 'sponsored post' }), [
                rule({ match: 'title', mode: 'pattern', terms: ['sp*n'] }),
            ]),
        ).to.equal(true);
        expect(
            isMutedArticle(article({ title: 'soup' }), [rule({ match: 'title', mode: 'pattern', terms: ['sp*n'] })]),
        ).to.equal(false);
    });

    it('previews hidden articles', () => {
        const preview = previewMutedArticles([article(), article({ id: 'a2', title: 'Other' })], rule(), undefined);
        expect(preview.hidden).to.equal(1);
        expect(preview.total).to.equal(2);
        expect(preview.samples).to.deep.equal(['Hello world']);
    });
});
