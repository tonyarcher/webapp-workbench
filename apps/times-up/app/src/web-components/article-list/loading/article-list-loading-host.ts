import type { Virtualizer } from '@tanstack/virtual-core';
import type { Article, ArticleSort, Feed, Folder, ListViewType, View } from '../../../packages/core/types';
import type { LoadState } from './article-list-load-state';

/** Everything the list loader reads and writes on the component. */
export interface LoadingHost {
    view: View;
    items: Article[];
    loadError: string | null;
    loadState: LoadState;
    cursors: Map<string, string | undefined>;
    feedHasMore: Map<string, boolean>;
    hasMoreSingle: boolean;
    cursor: number;
    feedWindowOffset: number;
    lastFeedSetKey: string;
    lastAutoMark: number;
    selectedIds: string[];
    selectAnchor: number;
    hideRead: boolean;
    unreadOnly: boolean;
    priorityOnly: boolean;
    priorityHidden: number;
    sort: ArticleSort;
    pageSize: number;
    listView: ListViewType;
    cols: number;
    mutedHidden: number;
    virtualizer: Virtualizer<HTMLDivElement, HTMLDivElement> | undefined;
    virtualizerCleanup?: () => void;
    scrollElRef: { value: HTMLDivElement | null };
    library: { data?: { feeds: Feed[]; folders: Folder[] } };
    resumeApplied: boolean;
    resumeArticleId: string | null;
    deepLinkArticleId: string | null;
    deepLinkArticle: Article | null;
}
