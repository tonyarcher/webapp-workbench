import { VanillaElement, element as make } from '../vanilla-element';
import { toScrollItem } from '../../services/scroll-item';
import {
    communityPostsInfiniteQuery,
    hydrateCommunityPosts,
    hydratePosts,
    InfiniteQueryController,
    postsInfiniteQuery,
} from '../../query/query';
import type { CanonicalPostPage, NsfwFilter, PostFeedType, PostSort, Software } from '../../types';
import type { ScrollItem, ScrollViewport } from 'vertical-scroll-component';
import 'vertical-scroll-component';
import styles from './scroll-feed.css?inline';

export class ScrollFeed extends VanillaElement {
    static override styles = { cssText: styles };

    private _instance = '';
    private _feedType: PostFeedType = 'All';
    private _sort: PostSort = 'Hot';
    private _software: Software = 'lemmy';
    private _nsfwFilter: NsfwFilter = 'Include';
    private _auth = '';
    private _communityId: number | null = null;
    private resetKey = '';
    private items: ScrollItem[] = [];

    private readonly query = new InfiniteQueryController<CanonicalPostPage, Error, number | string>(this, () =>
        this._communityId === null
            ? postsInfiniteQuery(
                  this._instance,
                  this._feedType,
                  this._sort,
                  this._software,
                  this._nsfwFilter,
                  this._auth,
              )
            : communityPostsInfiniteQuery(
                  this._instance,
                  this._communityId,
                  this._sort,
                  this._software,
                  this._nsfwFilter,
                  this._auth,
              ),
    );

    private prevParams = '';
    private lastData: unknown = null;
    private viewport: ScrollViewport | null = null;
    private loadMoreRow: HTMLDivElement | null = null;

    get instance(): string {
        return this._instance;
    }
    set instance(next: string) {
        this.setProp('instance', next, (v) => (this._instance = v));
    }
    get feedType(): PostFeedType {
        return this._feedType;
    }
    set feedType(next: PostFeedType) {
        this.setProp('feedType', next, (v) => (this._feedType = v));
    }
    get sort(): PostSort {
        return this._sort;
    }
    set sort(next: PostSort) {
        this.setProp('sort', next, (v) => (this._sort = v));
    }
    get software(): Software {
        return this._software;
    }
    set software(next: Software) {
        this.setProp('software', next, (v) => (this._software = v));
    }
    get nsfwFilter(): NsfwFilter {
        return this._nsfwFilter;
    }
    set nsfwFilter(next: NsfwFilter) {
        this.setProp('nsfwFilter', next, (v) => (this._nsfwFilter = v));
    }
    get auth(): string {
        return this._auth;
    }
    set auth(next: string) {
        this.setProp('auth', next, (v) => (this._auth = v));
    }
    get communityId(): number | null {
        return this._communityId;
    }
    set communityId(next: number | null) {
        this.setProp('communityId', next, (v) => (this._communityId = v));
    }

    private setProp<T>(name: string, next: T, assign: (value: T) => void): void {
        const current = (this as unknown as Record<string, T>)[`_${name}`];
        if (current === next) return;
        assign(next);
        this.requestUpdate(name, current);
    }

    override connectedCallback(): void {
        super.connectedCallback();
        const hydrate =
            this._communityId === null
                ? hydratePosts(this._instance, this._feedType, this._sort, this._nsfwFilter, this._software, this._auth)
                : hydrateCommunityPosts(
                      this._instance,
                      this._communityId,
                      this._sort,
                      this._nsfwFilter,
                      this._software,
                      this._auth,
                  );
        void hydrate.catch(() => {});
    }

    override willUpdate(): void {
        const params = JSON.stringify([
            this._instance,
            this._feedType,
            this._sort,
            this._nsfwFilter,
            this._software,
            this._communityId,
            this._auth,
        ]);
        if (this.prevParams !== '' && params !== this.prevParams) this.resetKey = params;
        this.prevParams = params;

        const data = this.query.value.data;
        if (data && data !== this.lastData) {
            this.lastData = data;
            this.items = data.pages.flatMap((page) => page.items.map(toScrollItem));
        }
    }

    private get loading(): boolean {
        return this.query.value.status === 'pending';
    }

    private get error(): string | null {
        const { status, error } = this.query.value;
        if (status === 'error') return error instanceof Error ? error.message : String(error);
        return null;
    }

    private readonly onNearEnd = (): void => {
        if (this.query.hasNextPage && !this.query.isFetchingNextPage) this.query.fetchNextPage();
    };

    private readonly onRetry = (): void => {
        this.query.refetch();
    };

    override render(): void {
        if (!this.viewport) {
            const viewport = document.createElement('vsc-scroll-viewport') as ScrollViewport;
            viewport.setAttribute('label', 'Community feed');
            viewport.addEventListener('near-end', this.onNearEnd);
            viewport.addEventListener('retry', this.onRetry);
            this.viewport = viewport;
            this.renderRoot.appendChild(viewport);
            const row = make('div', 'scroll-more');
            row.hidden = true;
            const loadMore = make('button', 'scroll-more-button', 'Load more');
            loadMore.type = 'button';
            loadMore.addEventListener('click', () => this.query.fetchNextPage(true));
            row.appendChild(loadMore);
            this.renderRoot.appendChild(row);
            this.loadMoreRow = row;
        }
        const viewport = this.viewport;
        // The viewport invalidates even for identical values, and re-applies
        // startIndex on update. Patch only real changes so paging never snaps back.
        if (viewport.items !== this.items) viewport.items = this.items;
        if (viewport.loading !== this.loading) viewport.loading = this.loading;
        if (viewport.error !== this.error) viewport.error = this.error;
        if (viewport.resetKey !== this.resetKey) viewport.resetKey = this.resetKey;
        if (this.loadMoreRow) {
            this.loadMoreRow.hidden = !(
                this.query.reachedAutoLimit &&
                !this.query.isFetchingNextPage &&
                !this.loading &&
                !this.error
            );
        }
    }
}

customElements.define('eb-scroll-feed', ScrollFeed);

declare global {
    interface HTMLElementTagNameMap {
        'eb-scroll-feed': ScrollFeed;
    }
}
