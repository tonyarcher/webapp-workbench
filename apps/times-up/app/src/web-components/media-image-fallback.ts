import { cardPlaceholderStyle, isFallbackImageUrl } from '../services/content/image';
import type { Article } from '../packages/core/types';

/**
 * Build a lazy media element. A feed icon or missing image is marked so
 * lazy-img can ask the API for the publisher's advertised image.
 */
export function createLazyMedia(className: string, article: Article, image: string | undefined): HTMLElement {
    const el = document.createElement('lazy-img') as HTMLElement & { src: string };
    el.className = className;
    if (image) {
        el.src = image;
    } else {
        el.setAttribute('style', cardPlaceholderStyle(article));
    }
    if (isFallbackImageUrl(image)) {
        el.setAttribute('data-article-id', article.id);
        el.setAttribute('data-image-fallback', '1');
    }
    return el;
}
