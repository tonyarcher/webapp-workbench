import { cardPlaceholderStyle, isFallbackImageUrl } from '../services/content/image';
import type { Article } from '../packages/core/types';

/**
 * Builds a lazy media element. A feed icon or missing image is marked so
 * lazy-img can ask the API for the publisher's advertised image.
 */
export class LazyMedia {
    private readonly className: string;
    private readonly article: Article;
    private readonly image: string | undefined;

    constructor(className: string, article: Article, image: string | undefined) {
        this.className = className;
        this.article = article;
        this.image = image;
    }

    build(): HTMLElement {
        const el = document.createElement('lazy-img') as HTMLElement & { src: string };
        el.className = this.className;
        if (this.image) {
            el.src = this.image;
        } else {
            el.setAttribute('style', cardPlaceholderStyle(this.article));
        }
        if (isFallbackImageUrl(this.image)) {
            el.setAttribute('data-article-id', this.article.id);
            el.setAttribute('data-image-fallback', '1');
        }
        return el;
    }
}
