import styles from './article-list.css?inline';
import scrollArrowStyles from '../scroll-arrows.css?inline';
import { ArticleListInteractionStage } from './interaction/article-list-interaction-stage';
import '../advanced-menu/advanced-menu';
import '../lazy-img/lazy-img';
import '../video-header/video-header';

export { INTERESTING_BATCH } from './interesting/article-list-interesting';

/** Vanilla custom element; behavior lives in typed `article-list-*` host modules. */
export class ArticleList extends ArticleListInteractionStage {
    static styles = { cssText: styles + scrollArrowStyles };

    constructor() {
        super();
        this.scrollEl.addEventListener('scroll', this.onScroll);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'article-list': ArticleList;
    }
}

customElements.define('article-list', ArticleList);
