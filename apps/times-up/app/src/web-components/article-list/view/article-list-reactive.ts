import { areHighlightsEnabled } from '../../../services/content/highlights';
import { DEFAULT_INTERESTING_STRICTNESS } from '../../../services/interests/interesting-settings';
import { DEFAULT_CATCH_UP_BUDGET } from '../../../services/reading/catch-up';
import type { Article, ArticleSort, ListDensity, ListViewType, View } from '../../../packages/core/types';
import type { MenuAnchor } from '../../feed-menu/feed-menu';
import type { ArticleListBase } from '../article-list-base';
import { initialLoadState } from '../loading/article-list-load-state';
import { DEFAULT_PAGE_SIZE, DEFAULT_VIEW_SETTINGS } from './article-list-settings';
import { DEFAULT_CARD_COLS } from './article-list-virtualizer';

/** Define a reactive accessor on a Lit host without a class field. */
export function defineReactive<T>(
    host: { requestUpdate(name: string, previous: T): void },
    name: string,
    initial: T,
): void {
    let current = initial;
    Object.defineProperty(host, name, {
        configurable: true,
        enumerable: true,
        get(): T {
            return current;
        },
        set(next: T): void {
            if (Object.is(current, next)) return;
            const previous = current;
            current = next;
            host.requestUpdate(name, previous);
        },
    });
}

/** Reactive properties for ArticleList, defined from its constructor. */
export function defineArticleListProps(host: ArticleListBase): void {
    defineReactive(host, 'view', { kind: 'all' } satisfies View);
    defineReactive(host, 'resumeArticleId', null);
    defineReactive(host, 'deepLinkArticleId', null);
    defineReactive(host, 'active', true);
    defineReactive(host, 'items', [] as Article[]);
    defineReactive(host, 'loadState', initialLoadState());
    defineReactive(host, 'unreadOnly', false);
    defineReactive(host, 'hideRead', false);
    defineReactive(host, 'markOnScroll', false);
    defineReactive(host, 'priorityOnly', false);
    defineReactive(host, 'priorityHidden', 0);
    defineReactive(host, 'selectedIds', [] as string[]);
    defineReactive(host, 'sort', 'hot' as ArticleSort);
    defineReactive(host, 'cursor', -1);
    defineReactive(host, 'listView', 'detailed' as ListViewType);
    defineReactive(host, 'density', DEFAULT_VIEW_SETTINGS.density as ListDensity);
    defineReactive(host, 'maxCardCols', DEFAULT_VIEW_SETTINGS.maxCardCols);
    defineReactive(host, 'cols', DEFAULT_CARD_COLS);
    defineReactive(host, 'pageSize', DEFAULT_PAGE_SIZE);
    defineReactive(host, 'advancedOpen', false);
    defineReactive(host, 'marking', false);
    defineReactive(host, 'catchUpBudget', DEFAULT_CATCH_UP_BUDGET);
    defineReactive(host, 'advancedAnchor', null as MenuAnchor | null);
    defineReactive(host, 'interestingStrictness', DEFAULT_INTERESTING_STRICTNESS);
    defineReactive(host, 'loadError', null as string | null);
    defineReactive(host, 'mutedHidden', 0);
    defineReactive(host, 'rowExcerpts', {} as Record<string, string | null>);
    defineReactive(host, 'highlightsOn', areHighlightsEnabled());
    defineReactive(host, 'rowHighlights', { open: {}, loading: {}, data: {} });
    defineReactive(host, 'slideshowIndex', 0);
    defineReactive(host, 'slideshowAutoAdvance', false);
    defineReactive(host, 'savedArticleIds', new Set<string>());
    defineReactive(host, 'activeRefreshKeys', [] as string[]);
}
