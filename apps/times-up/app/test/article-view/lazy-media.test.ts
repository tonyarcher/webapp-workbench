import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { LazyMedia } from '../../src/web-components/lazy-media';
import type { Article } from '../../src/packages/core/types';

const ARTICLE_ID = 'article-1';
const CLASS_NAME = 'grid-card-img';
const REAL_IMAGE = 'https://img.example.com/cover.jpg';

const article = { id: ARTICLE_ID, title: 'Title' } as unknown as Article;

describe('LazyMedia', () => {
    it('sets src and class for a real image without fallback marking', () => {
        const el = new LazyMedia(CLASS_NAME, article, REAL_IMAGE).build() as HTMLElement & { src: string };
        expect(el.tagName).to.equal('LAZY-IMG');
        expect(el.className).to.equal(CLASS_NAME);
        expect(el.src).to.equal(REAL_IMAGE);
        expect(el.getAttribute('data-image-fallback')).to.equal(null);
    });
});
