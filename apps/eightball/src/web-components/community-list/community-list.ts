import { VanillaElement, append, element as make } from '../vanilla-element';
import { communitiesInfiniteQuery, hydrateCommunities, InfiniteQueryController } from '../../query/query';
import { navigate } from '../../router';
import type { CommunityPage, CommunitySort, FeedType, LemmyCommunity, NsfwFilter, Software } from '../../types';
import { VirtualizerController } from '../virtual-list';
import '../community-card/community-card';
import styles from './community-list.css?inline';

const SEARCH_DEBOUNCE_MS = 400;

export class CommunityList extends VanillaElement {
    static override styles = { cssText: styles };

    private _instance = '';
    private _type: FeedType = 'All';
    private _sort: CommunitySort = 'Hot';
    private _software: Software = 'lemmy';
    private _nsfwFilter: NsfwFilter = 'Include';
    private _auth = '';
    private search = '';

    private readonly query = new InfiniteQueryController<CommunityPage>(this, () =>
        communitiesInfiniteQuery(
            this._instance,
            this._type,
            this._sort,
            this.search,
            this._software,
            this._nsfwFilter,
            this._auth,
        ),
    );
    private readonly virtualizer = new VirtualizerController<LemmyCommunity>(
        this,
        () => this.listEl,
        () => this.communities,
        () => this.onNearEnd(),
    );
    private listEl: HTMLElement | null = null;
    private searchTimer: ReturnType<typeof setTimeout> | null = null;
    private prevSearch = '';
    private prevParams = '';
    private resetScroll = false;

    private rendered = false;
    private listHost!: HTMLDivElement;
    private scroller: HTMLDivElement | null = null;
    private spacer: HTMLDivElement | null = null;
    private more: HTMLDivElement | null = null;
    private rowsKey = '';

    get instance(): string {
        return this._instance;
    }
    set instance(next: string) {
        this.setProp('instance', next, (v) => (this._instance = v));
    }
    get type(): FeedType {
        return this._type;
    }
    set type(next: FeedType) {
        this.setProp('type', next, (v) => (this._type = v));
    }
    get sort(): CommunitySort {
        return this._sort;
    }
    set sort(next: CommunitySort) {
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

    private setProp<T>(name: string, next: T, assign: (value: T) => void): void {
        const current = (this as unknown as Record<string, T>)[`_${name}`];
        if (current === next) return;
        assign(next);
        this.requestUpdate(name, current);
    }

    override connectedCallback(): void {
        super.connectedCallback();
        void hydrateCommunities(
            this._instance,
            this._type,
            this._sort,
            '',
            this._nsfwFilter,
            this._software,
            this._auth,
        );
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
            this.searchTimer = null;
        }
    }

    override willUpdate(): void {
        const params = JSON.stringify([
            this._instance,
            this._type,
            this._sort,
            this._nsfwFilter,
            this._software,
            this._auth,
        ]);
        if (this.prevParams !== '' && params !== this.prevParams) {
            this.resetScroll = true;
            if (this.listEl) this.listEl.scrollTop = 0;
        }
        this.prevParams = params;
    }

    override updated(): void {
        if (this.search !== this.prevSearch) {
            this.prevSearch = this.search;
            this.resetScroll = true;
        }
        if (this.resetScroll) {
            this.resetScroll = false;
            if (this.listEl) this.listEl.scrollTop = 0;
        }
    }

    private get communities(): LemmyCommunity[] {
        const data = this.query.value.data;
        return data ? data.pages.flatMap((page) => page.communities) : [];
    }

    private onNearEnd(): void {
        if (this.query.hasNextPage && !this.query.isFetchingNextPage) this.query.fetchNextPage();
    }

    private readonly onSearchInput = (event: Event): void => {
        const value = (event.target as HTMLInputElement).value;
        if (this.searchTimer) clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => {
            this.searchTimer = null;
            this.search = value.trim();
            this.requestUpdate('search', null);
        }, SEARCH_DEBOUNCE_MS);
    };

    private retryNode(label: string): HTMLButtonElement {
        const button = make('button', 'retry-button', label);
        button.addEventListener('click', () => this.query.refetch());
        return button;
    }

    private renderState(host: HTMLDivElement): void {
        const { status, error, fetchStatus } = this.query.value;
        // A failed background refetch sets status 'error' but keeps cached
        // data; only blank the list when there is nothing to show.
        const showingList = status !== 'pending' && this.communities.length > 0;
        if (showingList) {
            this.renderList(host);
            return;
        }
        host.replaceChildren();
        this.scroller = null;
        this.spacer = null;
        this.more = null;
        this.listEl = null;
        this.rowsKey = '';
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
                make('p', 'state-title', 'Could not load communities'),
                make('p', 'state-detail', error instanceof Error ? error.message : String(error)),
            );
            append(actions, this.retryNode('Retry'), settings);
            state.appendChild(actions);
            host.appendChild(state);
            return;
        }
        const empty = make('div', 'list-state');
        empty.appendChild(make('p', 'state-title', 'No communities found'));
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
            this.rowsKey = '';
        }
        const spacer = this.spacer!;
        spacer.style.height = `${this.virtualizer.totalSize}px`;
        const virtualItems = this.virtualizer.virtualItems;
        const rowsKey = virtualItems.map((item) => `${item.index}:${item.start}`).join('|');
        if (rowsKey !== this.rowsKey) {
            this.rowsKey = rowsKey;
            const rows = virtualItems.flatMap((virtual) => {
                const community = this.communities[virtual.index];
                if (!community) return [];
                const row = make('div', 'list-item');
                row.dataset['index'] = String(virtual.index);
                row.style.transform = `translateY(${virtual.start}px)`;
                const card = document.createElement('eb-community-card') as HTMLElement & {
                    community?: LemmyCommunity;
                };
                card.community = community;
                row.appendChild(card);
                this.virtualizer.measureElement(row);
                return [row];
            });
            spacer.replaceChildren(...rows);
        } else {
            spacer.querySelectorAll<HTMLElement>('.list-item').forEach((row) => {
                const index = Number(row.dataset['index']);
                const card = row.querySelector('eb-community-card') as
                    | (HTMLElement & { community?: LemmyCommunity })
                    | null;
                const community = this.communities[index];
                if (card && community && card.community !== community) card.community = community;
            });
        }
        const more = this.more!;
        more.replaceChildren();
        if (this.query.isFetchingNextPage) {
            const spinner = make('span', 'spinner');
            spinner.setAttribute('aria-label', 'Loading more');
            more.appendChild(spinner);
        } else if (this.query.value.status === 'error') {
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
        } else {
            more.appendChild(make('span', 'more-hint'));
        }
    }

    override render(): void {
        if (!this.rendered) {
            const header = make('div', 'community-header');
            const search = make('input', 'search-input');
            search.type = 'search';
            search.placeholder = 'Search communities';
            search.addEventListener('input', this.onSearchInput);
            header.appendChild(search);
            this.listHost = make('div', 'list-host');
            append(this.renderRoot, header, this.listHost);
            this.rendered = true;
        }
        this.renderState(this.listHost);
    }
}

customElements.define('eb-community-list', CommunityList);

declare global {
    interface HTMLElementTagNameMap {
        'eb-community-list': CommunityList;
    }
}
