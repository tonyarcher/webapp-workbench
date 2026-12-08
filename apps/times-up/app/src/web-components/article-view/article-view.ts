import styles from './article-view.css?inline';
import { ArticleViewChromeStage } from './chrome/article-view-chrome-stage';
import '../speed-read-view/speed-read-view';
import '../similar-feeds-view/similar-feeds-view';

/** Article reading dialog; behavior lives in typed `article-view-*` host/stage modules. */
export class ArticleView extends ArticleViewChromeStage {
    static styles = { cssText: styles };
}

customElements.define('article-view', ArticleView);

declare global {
    interface HTMLElementTagNameMap {
        'article-view': ArticleView;
    }
}
