import { VanillaElement, append, element as make } from '../vanilla-element';
import {
    communityPostsInfiniteQuery,
    hydrateCommunityPosts,
    hydratePosts,
    InfiniteQueryController,
    postsInfiniteQuery,
} from '../../query/query';
import { navigate } from '../../router';
import type { CanonicalItem, CanonicalPostPage, NsfwFilter, PostFeedType, PostSort, Software } from '../../types';
import '../post-card/post-card';
import styles from './post-list.css?inline';

export class PostList extends VanillaElement {
    static override styles = { cssText: styles };

    private _instance = '';
    private _feedType: PostFeedType = 'All';
    private _sort: PostSort = 'Hot';
    private _software: Software = 'lemmy';
    private _nsfwFilter: NsfwFilter = 'Include';
    private _auth = '';
    private _communityId: number | null = null;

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
    private listEl: HTMLElement | null = null;
    private rowCards: (HTMLElement & { post?: CanonicalItem })[] = [];
    private sentinel: IntersectionObserver | null = null;
    private prevParams = '';

    private rendered = false;
    private listHost!: HTMLDivElement;
    private scroller: HTMLDivElement | null = null;
    private spacer: HTMLDivElement | null = null;
    private more: HTMLDivElement | null = null;
    private static readonly SENTINEL_ROOT_MARGIN = '1600px 0px';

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
        void hydrate;
    }

    /** Reset to the top when the feed source or parameters change. */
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
        if (this.prevParams !== '' && params !== this.prevParams && this.listEl) this.listEl.scrollTop = 0;
        this.prevParams = params;
    }

    private get posts(): CanonicalItem[] {
        const data = this.query.value.data;
        return data ? data.pages.flatMap((page) => page.items) : [];
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.sentinel?.disconnect();
        this.sentinel = null;
    }

    /** Footer sentinel: paging fires as the end approaches, like a plain web timeline. */
    private observeMore(scroller: HTMLElement, more: HTMLElement): void {
        this.sentinel?.disconnect();
        this.sentinel = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) this.onNearEnd();
            },
            { root: scroller, rootMargin: PostList.SENTINEL_ROOT_MARGIN },
        );
        this.sentinel.observe(more);
    }

    private onNearEnd(): void {
        if (this.query.hasNextPage && !this.query.isFetchingNextPage) this.query.fetchNextPage();
    }

    private retryNode(label: string): HTMLButtonElement {
        const button = make('button', 'retry-button', label);
        button.addEventListener('click', () => this.query.refetch());
        return button;
    }

    private renderState(host: HTMLDivElement): void {
        const { status, error, fetchStatus } = this.query.value;
        // A failed background refetch sets status 'error' but keeps cached
        // data; only blank the list when there is nothing to show.
        const showingList = status !== 'pending' && this.posts.length > 0;
        if (showingList) {
            this.renderList(host);
            return;
        }
        host.replaceChildren();
        this.scroller = null;
        this.spacer = null;
        this.more = null;
        this.listEl = null;
        this.rowCards = [];
        if (status === 'pending' && fetchStatus === 'paused') {
            const state = make('div', 'list-state');
            append(
                state,
                make('p', 'state-title', 'Waiting for network'),
                make('p', 'state-detail', 'The browser reports being offline — reconnecting and retrying.'),
                this.retryNode('Retry now'),
            );
            host.appendChild(state);
            return;
        }
        if (status === 'pending') {
            const state = make('div', 'list-state');
            const SKELETON_ROWS = 5;
            for (let i = 0; i < SKELETON_ROWS; i++) state.appendChild(make('div', 'skeleton-row'));
            host.appendChild(state);
            return;
        }
        if (status === 'error') {
            const state = make('div', 'list-state error');
            const actions = make('div', 'state-actions');
            const settings = make('button', 'retry-button', 'Change instance');
            settings.addEventListener('click', () => navigate({ kind: 'settings' }));
            append(
                state,
                make('p', 'state-title', 'Could not load the feed'),
                make('p', 'state-detail', error instanceof Error ? error.message : String(error)),
            );
            append(actions, this.retryNode('Retry'), settings);
            state.appendChild(actions);
            host.appendChild(state);
            return;
        }
        const empty = make('div', 'list-state');
        empty.appendChild(make('p', 'state-title', 'Nothing here yet'));
        host.appendChild(empty);
    }

    private renderList(host: HTMLDivElement): void {
        if (!this.scroller || this.scroller.parentNode !== host) {
            const scroller = make('div', 'list-scroller');
            const spacer = make('div', 'list-spacer');
            const more = make('div', 'list-more');
            append(scroller, spacer, more);
            host.replaceChildren(scroller);
            this.scroller = scroller;
            this.spacer = spacer;
            this.more = more;
            this.listEl = scroller;
            this.rowCards = [];
            this.observeMore(scroller, more);
        }
        const spacer = this.spacer!;
        const posts = this.posts;
        // Plain flow rendering (Twitter/Mastodon-style): every loaded post is
        // a normal block in the scroller, rows reconciled by index so a
        // refetch patches card data in place without touching scroll offset.
        for (let index = 0; index < posts.length; index++) {
            const post = posts[index]!;
            let card = this.rowCards[index];
            if (!card) {
                const row = make('div', 'list-item');
                row.dataset['index'] = String(index);
                card = document.createElement('eb-post-card') as HTMLElement & { post?: CanonicalItem };
                card.post = post;
                row.appendChild(card);
                spacer.appendChild(row);
                this.rowCards[index] = card;
                continue;
            }
            if (card.post !== post) card.post = post;
        }
        while (this.rowCards.length > posts.length) {
            const card = this.rowCards.pop();
            const row = card?.parentNode;
            if (row instanceof HTMLElement) row.remove();
        }
        const more = this.more!;
        more.replaceChildren();
        if (this.query.isFetchingNextPage) {
            const spinner = make('span', 'spinner');
            spinner.setAttribute('aria-label', 'Loading more');
            more.appendChild(spinner);
        } else if (this.query.value.status === 'error') {
            // Cached rows stay visible after a failed background fetch, but
            // the failure needs a visible retry instead of a silent hint.
            const detail =
                this.query.value.error instanceof Error
                    ? this.query.value.error.message
                    : String(this.query.value.error);
            more.appendChild(make('span', 'end-hint', detail));
            more.appendChild(this.retryNode('Retry'));
        } else if (this.query.reachedAutoLimit) {
            const loadMore = make('button', 'retry-button', 'Load more');
            loadMore.addEventListener('click', () => this.query.fetchNextPage(true));
            more.appendChild(loadMore);
        } else if (this.query.hasNextPage) {
            more.appendChild(make('span', 'more-hint'));
        } else {
            more.appendChild(make('span', 'end-hint', 'You are all caught up'));
        }
    }

    override render(): void {
        if (!this.rendered) {
            this.listHost = make('div', 'list-host');
            this.renderRoot.appendChild(this.listHost);
            this.rendered = true;
        }
        this.renderState(this.listHost);
    }
}

customElements.define('eb-post-list', PostList);

declare global {
    interface HTMLElementTagNameMap {
        'eb-post-list': PostList;
    }
}
