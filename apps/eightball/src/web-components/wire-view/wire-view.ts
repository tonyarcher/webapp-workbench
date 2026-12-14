import { VanillaElement, append, element as make } from '../vanilla-element';
import { fetchPostPage, nextPostPage } from '../../query/query-fetch';
import type { FilteredPostPage } from '../../query/query-fetch';
import { chipsOf, pollOf } from '../../services/scroll-item';
import { condenseItem, fetchSiloPicks, topHashtags, wirePresetName } from '../../services/canonical/wire';
import {
    applyInterestContext,
    contextualizePage,
    fetchAggregatedContext,
    fetchInterestContext,
} from '../../services/canonical/silo-context';
import type { SiloInterestContext } from '../../services/canonical/silo-context';
import { browserWorkbenchDeps, getWorkbenchAccessToken } from '../../services/workbench/workbench-auth';
import { appConfig, resolveIdentityBase } from '../../services/workbench/config';
import { compactNumber, timeAgo } from '../../services/format';
import { safeUrl } from '../../services/url';
import type { CanonicalItem, NsfwFilter, PostFeedType, PostSort, Software, WireWeights } from '../../types';
import styles from './wire-view.css?inline';

const PERCENT = 100;
const NEAR_END_ROOT_MARGIN = '1200px 0px';
const PICKS_MERGE_LIMIT = 20;
const PICKS_WEAVE_EVERY = 4;
const PICKS_FIRST_SLOT = 3;
const PICKS_TERM_LIMIT = 8;
const UINT32 = 4294967296;

function freshSalt(): number {
    const salt = (Date.now() ^ Math.floor(Math.random() * UINT32)) >>> 0;
    return salt === 0 ? 1 : salt;
}

export type WireFetchPage = (pageParam: number | string) => Promise<FilteredPostPage>;

interface WireParams {
    instance: string;
    feedType: PostFeedType;
    sort: PostSort;
    software: Software;
    nsfwFilter: NsfwFilter;
    auth: string;
}

export class WireView extends VanillaElement {
    static override styles = { cssText: styles };

    private _instance = '';
    private _feedType: PostFeedType = 'All';
    private _sort: PostSort = 'Hot';
    private _software: Software = 'lemmy';
    private _nsfwFilter: NsfwFilter = 'Include';
    private _auth = '';
    private _wireWeights: WireWeights | null = null;
    /** Test seam: page fetcher (defaults to the posts query fetcher). */
    fetchPage: WireFetchPage | null = null;
    /** Test seam: Silo interest context fetcher (signed-in or aggregated). */
    fetchContext: ((token: string) => Promise<SiloInterestContext | null>) | null = null;
    /** Test seam: Times Up picks fetcher (defaults to Silo /articles/picks). */
    fetchPicks: ((terms: string[]) => Promise<CanonicalItem[]>) | null = null;

    private items: CanonicalItem[] = [];
    private nextCursor: number | string | undefined = undefined;
    private expandedId: string | null = null;
    private loadingInitial = false;
    private loadingMore = false;
    private exhausted = false;
    private error = '';
    private loadedKey = '';
    private seenIds = new Set<string>();
    private generation = 0;
    /** Story-order salt; reseeded on Home/refresh. Test seam. */
    salt = 0;
    private siloContext: SiloInterestContext | null = null;

    private rendered = false;
    private root!: HTMLDivElement;
    private listEl!: HTMLDivElement;
    private moreEl!: HTMLDivElement;
    private presetEl: HTMLSpanElement | null = null;
    private sentinel: IntersectionObserver | null = null;

    private paramsKey(): string {
        return this.snapshotKey(this.snapshotParams());
    }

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
    get wireWeights(): WireWeights | null {
        return this._wireWeights;
    }
    set wireWeights(next: WireWeights | null) {
        if (this._wireWeights === next) return;
        const old = this._wireWeights;
        this._wireWeights = next;
        this.requestUpdate('wireWeights', old);
    }

    private setProp<T>(name: string, next: T, assign: (value: T) => void): void {
        const current = (this as unknown as Record<string, T>)[`_${name}`];
        if (current === next) return;
        assign(next);
        this.requestUpdate(name, current);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.sentinel?.disconnect();
        this.sentinel = null;
    }

    private fetchPageWithParams(snapshot: WireParams, pageParam: number | string): Promise<FilteredPostPage> {
        if (this.fetchPage) return this.fetchPage(pageParam);
        return fetchPostPage(snapshot, pageParam);
    }

    private snapshotParams(): WireParams {
        return {
            instance: this._instance,
            feedType: 'All',
            sort: 'Hot',
            software: this._software,
            nsfwFilter: 'Include',
            auth: this._auth,
        };
    }

    private snapshotKey(snapshot: WireParams): string {
        return [
            snapshot.instance,
            snapshot.feedType,
            snapshot.sort,
            snapshot.software,
            snapshot.nsfwFilter,
            snapshot.auth,
        ].join('|');
    }

    private resetItems(): void {
        this.items = [];
        this.nextCursor = undefined;
        this.exhausted = false;
        this.error = '';
        this.expandedId = null;
        this.seenIds = new Set<string>();
        this.siloContext = null;
    }

    private appendItems(incoming: CanonicalItem[]): void {
        for (const item of incoming) {
            if (this.seenIds.has(item.canonicalId)) continue;
            this.seenIds.add(item.canonicalId);
            this.items.push(item);
        }
    }

    private async loadInitial(): Promise<void> {
        if (this.loadingInitial) return;
        const generation = ++this.generation;
        if (!this.salt) this.salt = freshSalt();
        const snapshot = this.snapshotParams();
        const key = this.snapshotKey(snapshot);
        this.loadingInitial = true;
        this.loadingMore = false;
        this.error = '';
        this.resetItems();
        this.requestUpdate('loadingInitial', false);
        try {
            const firstPage = this._software === 'mastodon' ? '' : 1;
            const result = await this.fetchPageWithParams(snapshot, firstPage);
            if (generation !== this.generation) return;
            this.appendItems(contextualizePage(result.items, null, this.salt));
            const nextCursor = result.nextCursor;
            this.nextCursor = nextCursor === undefined ? nextPostPage(result) : (nextCursor ?? undefined);
            this.exhausted = this.nextCursor === undefined;
            this.loadedKey = key;
            void this.applySiloContext(generation);
        } catch (e) {
            if (generation !== this.generation) return;
            this.error = e instanceof Error ? e.message : String(e);
            this.loadedKey = key;
            this.exhausted = true;
        } finally {
            if (generation === this.generation) {
                this.loadingInitial = false;
                this.requestUpdate('loaded', null);
            }
        }
    }

    private siloBase(): string {
        const origin =
            typeof location === 'undefined' ? '' : resolveIdentityBase(appConfig().identityBase, location.origin);
        try {
            return new URL(origin).origin + '/silo/api';
        } catch {
            return '/silo/api';
        }
    }

    private async loadSiloContext(): Promise<SiloInterestContext | null> {
        if (this.fetchContext) {
            const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
            return this.fetchContext(token ?? '');
        }
        const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
        const base = this.siloBase();
        if (token) {
            const perUser = await fetchInterestContext(base, token);
            if (perUser) return perUser;
        }
        return fetchAggregatedContext(base);
    }

    private async applySiloContext(generation: number): Promise<void> {
        const context = await this.loadSiloContext().catch(() => null);
        if (generation !== this.generation) return;
        if (context) {
            this.siloContext = context;
            const applied = applyInterestContext(this.items, context, this.salt);
            for (const item of applied) this.seenIds.add(item.canonicalId);
            this.items = applied;
            this.requestUpdate('siloContext', null);
        }
        await this.applyTimesUpPicks(generation);
    }

    private picksTerms(): string[] {
        const fromContext = (this.siloContext?.interests ?? [])
            .filter((node) => node.enabled && node.key)
            .map((node) => node.key)
            .slice(0, PICKS_TERM_LIMIT);
        return fromContext.length > 0 ? fromContext : topHashtags(this.items, PICKS_TERM_LIMIT);
    }

    private async applyTimesUpPicks(generation: number): Promise<void> {
        const terms = this.picksTerms();
        const picks = this.fetchPicks
            ? await this.fetchPicks(terms).catch(() => [])
            : await fetchSiloPicks(this.siloBase(), terms).catch(() => []);
        if (generation !== this.generation || picks.length === 0) return;
        const fresh = picks.filter((item) => !this.seenIds.has(item.canonicalId)).slice(0, PICKS_MERGE_LIMIT);
        if (fresh.length === 0) return;
        // Picks carry comment counts, not upvotes, so raw-score ordering
        // would bury them after every fediverse post. Weave them in
        // every few slots instead, after mute/contextualize filtering.
        const contextualized = contextualizePage(fresh, this.siloContext, this.salt);
        const merged = [...this.items];
        let slot = PICKS_FIRST_SLOT;
        for (const pick of contextualized) {
            merged.splice(Math.min(slot, merged.length), 0, pick);
            slot += PICKS_WEAVE_EVERY;
        }
        this.items = merged;
        for (const item of this.items) this.seenIds.add(item.canonicalId);
        this.requestUpdate('siloPicks', null);
    }

    private async loadMore(): Promise<void> {
        if (this.loadingMore || this.loadingInitial || this.exhausted || this.nextCursor === undefined) return;
        const generation = this.generation;
        const snapshot = this.snapshotParams();
        const cursor = this.nextCursor;
        this.loadingMore = true;
        this.requestUpdate('loadingMore', false);
        try {
            const result = await this.fetchPageWithParams(snapshot, cursor);
            if (generation !== this.generation) return;
            this.appendItems(contextualizePage(result.items, this.siloContext, this.salt));
            const nextCursor = result.nextCursor;
            this.nextCursor = nextCursor === undefined ? nextPostPage(result) : (nextCursor ?? undefined);
            this.exhausted = this.nextCursor === undefined;
        } catch (e) {
            if (generation !== this.generation) return;
            this.error = e instanceof Error ? e.message : String(e);
            this.exhausted = true;
        } finally {
            if (generation === this.generation) {
                this.loadingMore = false;
                this.requestUpdate('loadedMore', null);
            }
        }
    }

    /** Public seam for tests and sentinel. */
    onNearEnd(): void {
        void this.loadMore();
    }

    private observeMore(more: HTMLElement): void {
        this.sentinel?.disconnect();
        this.sentinel = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) this.onNearEnd();
            },
            { root: this, rootMargin: NEAR_END_ROOT_MARGIN },
        );
        this.sentinel.observe(more);
    }

    refresh(): void {
        this.salt = freshSalt();
        this.generation++;
        this.loadingInitial = false;
        this.loadingMore = false;
        this.scrollTo({ top: 0, behavior: 'auto' });
        this.loadedKey = '';
        this.requestUpdate('refresh', null);
    }

    private handleLabel(item: CanonicalItem): string {
        if (item.software === 'mastodon') return `@${item.author.address || item.author.name}`;
        if (item.software === 'unknown') return `@${item.instanceHost}`;
        return `@${item.author.name}@${item.instanceHost}`;
    }

    private avatarFor(item: CanonicalItem): HTMLElement {
        const url = safeUrl(item.author.avatarUrl);
        if (url) {
            const img = make('img', 'wire-avatar');
            img.src = url;
            img.alt = '';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            return img;
        }
        const initial = (item.author.displayName ?? item.author.name).slice(0, 1).toUpperCase();
        return make('span', 'wire-avatar wire-avatar-initial', initial);
    }

    private renderExpanded(item: CanonicalItem): HTMLElement {
        const wrap = make('div', 'wire-expanded');
        if (item.bodyText) append(wrap, make('p', 'wire-full-body', item.bodyText));
        for (const ref of item.media) {
            if (ref.kind !== 'image') continue;
            const url = safeUrl(ref.url);
            if (!url) continue;
            const img = make('img', 'wire-full-media');
            img.src = url;
            img.alt = ref.altText ?? '';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            wrap.appendChild(img);
        }
        const poll = pollOf(item);
        if (poll) {
            const pollEl = make('div', 'wire-poll');
            const total = poll.options.reduce((sum, option) => sum + option.votes, 0);
            for (const option of poll.options) {
                const row = make('div', 'wire-poll-row');
                const pct = total > 0 ? Math.round((option.votes / total) * PERCENT) : 0;
                append(row, make('span', 'wire-poll-label', option.title), make('span', 'wire-poll-pct', `${pct}%`));
                pollEl.appendChild(row);
            }
            append(pollEl, make('p', 'wire-poll-total', `${total} votes`));
            wrap.appendChild(pollEl);
        }
        const chips = chipsOf(item);
        if (chips.length > 0) {
            const row = make('div', 'wire-chips');
            for (const chip of chips) {
                const url = safeUrl(chip.url);
                if (!url) {
                    row.appendChild(make('span', 'wire-chip', chip.label));
                    continue;
                }
                const anchor = make('a', 'wire-chip', chip.label);
                anchor.href = url;
                anchor.target = '_blank';
                anchor.rel = 'noopener noreferrer';
                row.appendChild(anchor);
            }
            wrap.appendChild(row);
        }
        const original = safeUrl(item.canonicalUrl);
        if (original) {
            const anchor = make('a', 'wire-original', 'Open original');
            anchor.href = original;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            wrap.appendChild(anchor);
        }
        return wrap;
    }

    private renderCard(item: CanonicalItem): HTMLElement {
        const card = make('article', 'wire-card');
        const head = make('div', 'wire-card-head');
        const who = make('div', 'wire-who');
        append(
            who,
            make('span', 'wire-name', item.author.displayName ?? item.author.name),
            make('span', 'wire-handle', this.handleLabel(item)),
            make('span', 'wire-time', timeAgo(item.publishedAt)),
        );
        head.append(this.avatarFor(item), who);
        const articleUrl = safeUrl(item.linkUrl ?? item.canonicalUrl);
        const text = articleUrl
            ? (() => {
                  const link = make('a', 'wire-text wire-text-link', condenseItem(item));
                  link.href = articleUrl;
                  link.target = '_blank';
                  link.rel = 'noopener noreferrer';
                  return link;
              })()
            : make('p', 'wire-text', condenseItem(item));
        const foot = make('div', 'wire-card-foot');
        const stats = `${compactNumber(item.counts.upvotes ?? item.counts.favourites ?? 0)} · ${compactNumber(item.counts.replies ?? 0)} comments`;
        if (item.extras['source'] === 'times-up') {
            foot.appendChild(make('span', 'wire-source', 'Times Up'));
        }
        append(foot, make('span', 'wire-stats', stats));
        if (articleUrl) {
            const articleLink = make('a', 'wire-article-link', 'Article');
            articleLink.href = articleUrl;
            articleLink.target = '_blank';
            articleLink.rel = 'noopener noreferrer';
            foot.appendChild(articleLink);
        }
        const expanded = this.expandedId === item.canonicalId;
        const toggle = make('button', 'wire-expand', expanded ? 'Show less' : 'Expand');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.addEventListener('click', () => {
            this.expandedId = expanded ? null : item.canonicalId;
            this.requestUpdate('expanded', item.canonicalId);
        });
        foot.appendChild(toggle);
        card.append(head, text, foot);
        if (expanded) card.appendChild(this.renderExpanded(item));
        return card;
    }

    override render(): void {
        if (this.presetEl) this.presetEl.textContent = ' · ' + wirePresetName(this._wireWeights);
        if (!this.rendered) {
            this.root = make('div', 'wire-page');
            const header = make('div', 'wire-header');
            const home = make('button', 'wire-home', 'Home');
            home.type = 'button';
            home.addEventListener('click', () => this.refresh());
            const title = make('h2', 'wire-title', 'The Wire');
            const preset = make('span', 'wire-preset', '');
            this.presetEl = preset;
            title.appendChild(preset);
            header.append(home, title);
            this.listEl = make('div', 'wire-list');
            this.moreEl = make('div', 'wire-more');
            this.root.append(header, this.listEl, this.moreEl);
            this.setContent(this.root);
            this.rendered = true;
            this.observeMore(this.moreEl);
        }
        if (!this.sentinel) this.observeMore(this.moreEl);
        if (this.loadedKey !== this.paramsKey() && !this.loadingInitial && this._instance) {
            void this.loadInitial();
            return;
        }
        this.listEl.replaceChildren();
        for (const item of this.items) this.listEl.appendChild(this.renderCard(item));
        this.moreEl.replaceChildren();
        if (this.loadingInitial) {
            this.moreEl.appendChild(make('p', 'wire-empty', 'Loading…'));
        } else if (this.error && this.items.length === 0) {
            this.moreEl.appendChild(make('p', 'wire-error', this.error));
        } else if (this.items.length === 0 && this.loadedKey === this.paramsKey()) {
            this.moreEl.appendChild(make('p', 'wire-empty', 'Nothing here yet.'));
        } else if (this.loadingMore) {
            this.moreEl.appendChild(make('p', 'wire-loading', 'Loading more…'));
        } else if (this.error) {
            this.moreEl.appendChild(make('p', 'wire-error', this.error));
        } else if (this.exhausted) {
            // No end-of-feed message; keep scrolling feel.
        }
    }
}

customElements.define('eb-wire-view', WireView);

declare global {
    interface HTMLElementTagNameMap {
        'eb-wire-view': WireView;
    }
}
