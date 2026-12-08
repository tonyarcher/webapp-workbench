import { VanillaElement, append, element as make } from '../vanilla-element';
import { communityQuery, hydrateCommunityPosts, QueryController } from '../../query/query';
import { compactNumber, timeAgo } from '../../services/format';
import { safeUrl } from '../../services/url';
import type { LemmyCommunity, NsfwFilter, PostSort, Software, ViewMode } from '../../types';
import '../post-list/post-list';
import '../scroll-feed/scroll-feed';
import styles from './community-view.css?inline';

export class CommunityView extends VanillaElement {
    static override styles = { cssText: styles };

    private _instance = '';
    private _communityId = 0;
    private _sort: PostSort = 'Hot';
    private _software: Software = 'lemmy';
    private _nsfwFilter: NsfwFilter = 'Include';
    private _viewMode: ViewMode = 'list';
    private _auth = '';

    private readonly communityController = new QueryController<LemmyCommunity>(this, () =>
        communityQuery(this._instance, this._communityId, this._software),
    );

    private rendered = false;
    private header!: HTMLDivElement;
    private postsHost!: HTMLDivElement;
    private listFeed!: HTMLElement & Record<string, unknown>;
    private scrollFeed!: HTMLElement & Record<string, unknown>;

    get instance(): string {
        return this._instance;
    }
    set instance(next: string) {
        this.set('instance', next, (v) => (this._instance = v));
    }
    get communityId(): number {
        return this._communityId;
    }
    set communityId(next: number) {
        this.set('communityId', next, (v) => (this._communityId = v));
    }
    get sort(): PostSort {
        return this._sort;
    }
    set sort(next: PostSort) {
        this.set('sort', next, (v) => (this._sort = v));
    }
    get software(): Software {
        return this._software;
    }
    set software(next: Software) {
        this.set('software', next, (v) => (this._software = v));
    }
    get nsfwFilter(): NsfwFilter {
        return this._nsfwFilter;
    }
    set nsfwFilter(next: NsfwFilter) {
        this.set('nsfwFilter', next, (v) => (this._nsfwFilter = v));
    }
    get viewMode(): ViewMode {
        return this._viewMode;
    }
    set viewMode(next: ViewMode) {
        this.set('viewMode', next, (v) => (this._viewMode = v));
    }
    get auth(): string {
        return this._auth;
    }
    set auth(next: string) {
        this.set('auth', next, (v) => (this._auth = v));
    }

    private set<T>(name: string, next: T, assign: (value: T) => void): void {
        const current = (this as unknown as Record<string, T>)[`_${name}`];
        if (current === next) return;
        assign(next);
        this.requestUpdate(name, current);
    }

    override connectedCallback(): void {
        super.connectedCallback();
        void hydrateCommunityPosts(
            this._instance,
            this._communityId,
            this._sort,
            this._nsfwFilter,
            this._software,
            this._auth,
        );
    }

    override render(): void {
        if (!this.rendered) this.build();
        this.syncHeader();
        this.syncFeed();
    }

    private build(): void {
        this.header = make('div', 'community-header');
        this.postsHost = make('div', 'community-posts');
        this.listFeed = document.createElement('lvs-post-list') as unknown as HTMLElement & Record<string, unknown>;
        this.scrollFeed = document.createElement('lvs-scroll-feed') as unknown as HTMLElement & Record<string, unknown>;
        append(this.renderRoot, this.header, this.postsHost);
        this.rendered = true;
    }

    private syncHeader(): void {
        const { status, data, error } = this.communityController.value;
        this.header.replaceChildren();
        if (status === 'error') {
            this.header.classList.add('error');
            append(
                this.header,
                make('p', 'state-title', 'Community not found'),
                make('p', 'state-detail', error instanceof Error ? error.message : String(error)),
            );
            return;
        }
        this.header.classList.remove('error');
        const banner = safeUrl(data?.banner ?? null);
        if (banner) {
            const img = make('img', 'community-banner');
            img.src = banner;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            this.header.appendChild(img);
        }
        const meta = make('div', 'community-meta');
        const iconWrap = make('div', 'community-icon');
        iconWrap.setAttribute('aria-hidden', 'true');
        const icon = safeUrl(data?.icon ?? null);
        if (icon) {
            const img = make('img');
            img.src = icon;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            iconWrap.appendChild(img);
        } else {
            iconWrap.appendChild(make('span', 'icon-fallback', data ? data.name.charAt(0).toUpperCase() : '?'));
        }
        const info = make('div', 'community-info');
        append(
            info,
            make('span', 'community-title', data?.title ?? 'Loading…'),
            make('span', 'community-name', data ? `!${data.name}${data.local ? ' · local' : ''}` : ''),
        );
        const stats = make('span', 'community-stats');
        if (data) {
            append(
                stats,
                make('span', 'stat', `${compactNumber(data.subscribers)} subscribers`),
                make('span', 'stat', `${compactNumber(data.posts)} posts`),
                make('span', 'stat', `${compactNumber(data.comments)} comments`),
                make('span', 'stat', timeAgo(data.published)),
            );
        }
        info.appendChild(stats);
        const actor = safeUrl(data?.actorId ?? null);
        append(meta, iconWrap, info);
        if (actor) {
            const link = make('a', 'external-link', 'Open on instance');
            link.href = actor;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            meta.appendChild(link);
        }
        this.header.appendChild(meta);
        if (data?.description) this.header.appendChild(make('p', 'community-description', data.description));
    }

    private syncFeed(): void {
        const scroll = this._viewMode === 'scroll';
        const feed = scroll ? this.scrollFeed : this.listFeed;
        if (this.postsHost.firstElementChild !== feed) this.postsHost.replaceChildren(feed);
        for (const [key, value] of [
            ['instance', this._instance],
            ['sort', this._sort],
            ['software', this._software],
            ['nsfwFilter', this._nsfwFilter],
            ['communityId', this._communityId],
            ['auth', this._auth],
        ] as const) {
            if (feed[key] !== value) feed[key] = value;
        }
    }
}

customElements.define('lvs-community-view', CommunityView);

declare global {
    interface HTMLElementTagNameMap {
        'lvs-community-view': CommunityView;
    }
}
