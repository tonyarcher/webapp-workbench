import type { FilteredPostPage } from '../../query/query-fetch';
import { fetchPostPage, nextPostPage } from '../../query/query-fetch';
import type { SiloInterestContext } from '../../services/canonical/silo-context';
import { applyInterestContext, contextualizePage } from '../../services/canonical/silo-context';
import { topicSignalsRevision, type SiloTopicSignal } from '../../services/canonical/silo-topics';
import { wirePresetName } from '../../services/canonical/wire';
import { browserWorkbenchDeps, getWorkbenchAccessToken } from '../../services/workbench/workbench-auth';
import type { CanonicalItem } from '../../types';
import { element as make } from '../vanilla-element';
import { renderCard, type WireCardHost } from './wire-view-card';
import {
    loadPicks,
    loadSiloContext,
    loadTopicSignals,
    mergeTimesUpPicks,
    PICKS_MERGE_LIMIT,
    picksTerms,
    wireParams,
    wireParamsKey,
    type WireParams,
} from './wire-view-picks';
import { WireViewProps } from './wire-view-props';
import styles from './wire-view.css?inline';

const NEAR_END_ROOT_MARGIN = '1200px 0px';
const UINT32 = 4294967296;

function freshSalt(): number {
    const salt = (Date.now() ^ Math.floor(Math.random() * UINT32)) >>> 0;
    return salt === 0 ? 1 : salt;
}

export type WireFetchPage = (pageParam: number | string) => Promise<FilteredPostPage>;

export class WireView extends WireViewProps implements WireCardHost {
    static override styles = { cssText: styles };

    /** Test seam: page fetcher (defaults to the posts query fetcher). */
    fetchPage: WireFetchPage | null = null;
    /** Test seam: Silo interest context fetcher (signed-in or aggregated). */
    fetchContext: ((token: string) => Promise<SiloInterestContext | null>) | null = null;
    /** Test seam: Times Up picks fetcher (defaults to Silo /articles/picks). */
    fetchPicks: ((terms: string[]) => Promise<CanonicalItem[]>) | null = null;
    /** Test seam: Silo per-user topic signals fetcher. */
    fetchSignals: ((token: string) => Promise<SiloTopicSignal[]>) | null = null;
    /** Test seam: overrides signed-in detection for the Times Up wire mix. */
    signedInOverride: boolean | null = null;

    private items: CanonicalItem[] = [];
    private nextCursor: number | string | undefined = undefined;
    private expandedKey: string | null = null;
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
    private topicSignals: SiloTopicSignal[] = [];
    private appliedSignalsRevision = -1;

    private rendered = false;
    private root!: HTMLDivElement;
    private listEl!: HTMLDivElement;
    private moreEl!: HTMLDivElement;
    private presetEl: HTMLSpanElement | null = null;
    private sentinel: IntersectionObserver | null = null;

    private paramsKey(): string {
        return wireParamsKey(wireParams(this.instance, this.software, this.auth));
    }

    get expandedId(): string | null {
        return this.expandedKey;
    }

    onToggleExpand = (item: CanonicalItem): void => {
        this.expandedKey = this.expandedKey === item.canonicalId ? null : item.canonicalId;
        this.requestUpdate('expanded', item.canonicalId);
    };

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.sentinel?.disconnect();
        this.sentinel = null;
    }

    private fetchPageWithParams(snapshot: WireParams, pageParam: number | string): Promise<FilteredPostPage> {
        if (this.fetchPage) return this.fetchPage(pageParam);
        return fetchPostPage(snapshot, pageParam);
    }

    private resetItems(): void {
        this.items = [];
        this.nextCursor = undefined;
        this.exhausted = false;
        this.error = '';
        this.expandedKey = null;
        this.seenIds = new Set<string>();
        this.siloContext = null;
        this.topicSignals = [];
        this.appliedSignalsRevision = -1;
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
        const snapshot = wireParams(this.instance, this.software, this.auth);
        const key = wireParamsKey(snapshot);
        this.loadingInitial = true;
        this.loadingMore = false;
        this.error = '';
        this.resetItems();
        this.requestUpdate('loadingInitial', false);
        try {
            const firstPage = this.software === 'mastodon' ? '' : 1;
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
            this.appliedSignalsRevision = topicSignalsRevision();
        } finally {
            if (generation === this.generation) {
                this.loadingInitial = false;
                this.requestUpdate('loaded', null);
            }
        }
    }

    private async applySiloContext(generation: number): Promise<void> {
        const signalsRevision = topicSignalsRevision();
        this.appliedSignalsRevision = signalsRevision;
        const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
        const signedIn = this.signedInOverride ?? !!token;
        const [context, topicSignals] = await Promise.all([
            loadSiloContext(this.fetchContext, token).catch(() => null),
            loadTopicSignals(this.fetchSignals, token).catch(() => []),
        ]);
        if (generation !== this.generation) return;
        this.topicSignals = topicSignals;
        if (context) {
            this.siloContext = context;
            const applied = applyInterestContext(this.items, context, this.salt, this.topicSignals);
            for (const item of applied) this.seenIds.add(item.canonicalId);
            this.items = applied;
            this.requestUpdate('siloContext', null);
        } else if (this.topicSignals.length > 0) {
            const applied = contextualizePage(this.items, null, this.salt, this.topicSignals);
            for (const item of applied) this.seenIds.add(item.canonicalId);
            this.items = applied;
            this.requestUpdate('topicSignals', null);
        }
        await this.applyTimesUpPicks(generation, signedIn);
    }

    private async applyTimesUpPicks(generation: number, signedIn: boolean): Promise<void> {
        const terms = picksTerms(this.siloContext, this.items);
        const picks = await loadPicks(this.fetchPicks, terms).catch(() => []);
        if (generation !== this.generation || picks.length === 0) return;
        const fresh = picks.filter((item) => !this.seenIds.has(item.canonicalId)).slice(0, PICKS_MERGE_LIMIT);
        if (fresh.length === 0) return;
        // Signed-in readers get Times Up picks as the primary stream with a
        // small fediverse tail; anonymous readers keep the fediverse weave.
        this.items = mergeTimesUpPicks(
            this.items,
            fresh,
            this.siloContext,
            this.salt,
            signedIn,
            this.wireWeights,
            this.topicSignals,
        );
        for (const item of this.items) this.seenIds.add(item.canonicalId);
        this.requestUpdate('siloPicks', null);
    }

    private async loadMore(): Promise<void> {
        if (this.loadingMore || this.loadingInitial || this.exhausted || this.nextCursor === undefined) return;
        const generation = this.generation;
        const snapshot = wireParams(this.instance, this.software, this.auth);
        const cursor = this.nextCursor;
        this.loadingMore = true;
        this.requestUpdate('loadingMore', false);
        try {
            const result = await this.fetchPageWithParams(snapshot, cursor);
            if (generation !== this.generation) return;
            this.appendItems(contextualizePage(result.items, this.siloContext, this.salt, this.topicSignals));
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

    override render(): void {
        if (this.presetEl) this.presetEl.textContent = ' · ' + wirePresetName(this.wireWeights);
        if (!this.rendered) {
            this.root = make('div', 'wire-page');
            const header = make('div', 'wire-header');
            const home = make('button', 'wire-home', 'Home');
            home.type = 'button';
            home.addEventListener('click', () => this.refresh());
            const title = make('h2', 'wire-title', 'Sloup');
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
        if (this.loadedKey !== this.paramsKey() && !this.loadingInitial && this.instance) {
            void this.loadInitial();
            return;
        }
        if (
            this.loadedKey !== '' &&
            this.loadedKey === this.paramsKey() &&
            !this.loadingInitial &&
            this.appliedSignalsRevision !== topicSignalsRevision()
        ) {
            // Topic choices changed on the Topics view; reload so mutes and
            // ranking apply to fresh items instead of the cached order.
            this.loadedKey = '';
            this.requestUpdate('topicSignalsRevision', null);
            return;
        }
        this.listEl.replaceChildren();
        for (const item of this.items) this.listEl.appendChild(renderCard(this, item));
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
