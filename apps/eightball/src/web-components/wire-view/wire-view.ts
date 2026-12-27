import type { FilteredPostPage } from '../../query/query-fetch';
import { fetchPostPage } from '../../query/query-fetch';
import type { SiloInterestContext } from '../../services/canonical/silo-context';
import { applyInterestContext, contextualizePage } from '../../services/canonical/silo-context';
import { wirePresetName } from '../../services/canonical/wire';
import { browserWorkbenchDeps, getWorkbenchAccessToken } from '../../services/workbench/workbench-auth';
import type { CanonicalItem } from '../../types';
import { element as make } from '../vanilla-element';
import { renderCard, type WireCardHost } from './wire-view-card';
import {
    loadPicks,
    loadSiloContext,
    mergeTimesUpPicks,
    PICKS_MERGE_LIMIT,
    picksTerms,
    wireParams,
    wireParamsKey,
    type WireParams,
} from './wire-view-picks';
import { WireViewProps } from './wire-view-props';
import { defaultWireSources, fetchProxyPage, initialSourceStates } from '../../services/wire/wire-proxy';
import type { WireSourceState } from '../../services/wire/wire-proxy';
import { coalesceSignals, signalsFromEvent } from '../../services/wire/wire-signals';
import { probeCompanion, submitWireSignals, WIRE_SIGNALS_FEATURE } from '../../services/workbench/companion';
import { appConfig } from '../../services/workbench/config';
import './wire-sources';
import './wire-verse';
import styles from './wire-view.css?inline';

const NEAR_END_ROOT_MARGIN = '1200px 0px';
const UINT32 = 4294967296;
const DWELL_MS = 2500;
const SIGNAL_FLUSH_MS = 4000;
const MAX_PENDING_SIGNALS = 12;

function freshSalt(): number {
    const salt = (Date.now() ^ Math.floor(Math.random() * UINT32)) >>> 0;
    return salt === 0 ? 1 : salt;
}

export type WireFetchPage = (pageParam: number | string) => Promise<FilteredPostPage>;

export class WireView extends WireViewProps implements WireCardHost {
    static override styles = { cssText: styles };

    /** Test seam: page fetcher (defaults to the posts query fetcher). */
    fetchPage: WireFetchPage | null = null;
    /** Test seam: multi-source page fetcher (defaults to fetchProxyPage). */
    fetchProxyPage: import('../../services/wire/wire-proxy').WirePageFetcher | null = null;
    /** Test seam: Silo interest context fetcher (signed-in or aggregated). */
    fetchContext: ((token: string) => Promise<SiloInterestContext | null>) | null = null;
    /** Test seam: Times Up picks fetcher (defaults to Silo /articles/picks). */
    fetchPicks: ((terms: string[]) => Promise<CanonicalItem[]>) | null = null;
    /** Test seam: overrides signed-in detection for the Times Up wire mix. */
    signedInOverride: boolean | null = null;
    /** Test seam: submits bounded signals to eightball-api. */
    submitSignals: ((signals: ReturnType<typeof signalsFromEvent>) => Promise<boolean>) | null = null;

    private items: CanonicalItem[] = [];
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
    private siloContextKey = '';
    private sourceStates: Record<string, WireSourceState> = {};
    private pendingSignals: ReturnType<typeof signalsFromEvent> = [];
    private signalTimer: ReturnType<typeof setTimeout> | null = null;
    private viewObserver: IntersectionObserver | null = null;
    private dwellStart = 0;
    private dwellItemKey = '';

    private rendered = false;
    private root!: HTMLDivElement;
    private listEl!: HTMLDivElement;
    private moreEl!: HTMLDivElement;
    private presetEl: HTMLSpanElement | null = null;
    private sourcesKey = '';
    private doneVerse = false;
    private sourcesPanel!: HTMLElement;
    private verseEl!: HTMLElement & { sources: CanonicalItem[]; reset: () => void };
    private sourcesButton!: HTMLButtonElement;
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
        this.viewObserver?.disconnect();
        this.viewObserver = null;
        if (this.signalTimer !== null) clearTimeout(this.signalTimer);
        this.signalTimer = null;
        this.flushSignals();
    }

    private fetchPageWithParams(snapshot: WireParams, pageParam: number | string): Promise<FilteredPostPage> {
        if (this.fetchPage) return this.fetchPage(pageParam);
        return fetchPostPage(snapshot, pageParam);
    }

    private resolvedSources(): ReturnType<typeof defaultWireSources> {
        if (this.sources.length > 0) return this.sources;
        return defaultWireSources({
            instance: this.instance,
            software: this.software,
            auth: this.auth,
        });
    }

    private readSourcePage(
        sources: ReturnType<typeof defaultWireSources>,
        snapshot: WireParams,
    ): Promise<{ items: CanonicalItem[]; states: Record<string, WireSourceState> }> {
        const params = {
            feedType: snapshot.feedType,
            sort: snapshot.sort,
            nsfwFilter: snapshot.nsfwFilter,
        };
        if (sources.length > 1) {
            return fetchProxyPage(sources, this.sourceStates, params, this.fetchProxyPage ?? undefined);
        }
        const first = sources[0];
        if (!first) return Promise.resolve({ items: [], states: {} });
        const state = this.sourceStates[first.id]?.cursor ?? (first.software === 'mastodon' ? '' : 1);
        const sourceParams: WireParams = {
            ...params,
            instance: first.instance,
            software: first.software,
            auth: first.auth,
        };
        return this.fetchPageWithParams(sourceParams, state).then((page) => {
            const next =
                page.nextCursor !== undefined
                    ? (page.nextCursor ?? undefined)
                    : page.rawCount > 0
                      ? Number(state) + 1
                      : undefined;
            const out: Record<string, WireSourceState> = {
                [first.id]: {
                    cursor: next ?? state,
                    exhausted: next === undefined,
                    error: null,
                },
            };
            return { items: page.items, states: out };
        });
    }

    private resetItems(): void {
        this.items = [];
        this.exhausted = false;
        this.error = '';
        this.expandedKey = null;
        this.seenIds = new Set<string>();
        this.siloContext = null;
        this.siloContextKey = '';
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
            const sources = this.resolvedSources();
            this.sourceStates = initialSourceStates(sources);
            const result = await this.readSourcePage(sources, snapshot);
            if (generation !== this.generation) return;
            this.sourceStates = result.states;
            const first = contextualizePage(result.items, null, this.salt);
            this.appendItems(first);
            if (this.verseEl && !this.doneVerse && first.length > 0) {
                this.doneVerse = true;
                this.verseEl.sources = first;
            }
            this.exhausted = Object.values(result.states).every((state) => state.exhausted);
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

    private async applySiloContext(generation: number): Promise<void> {
        const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
        const signedIn = this.signedInOverride ?? !!token;
        const context = await loadSiloContext(this.fetchContext, token).catch(() => null);
        if (generation !== this.generation) return;
        const contextKey = context?.builtAt ?? '';
        if (context && (this.siloContext === null || contextKey !== this.siloContextKey)) {
            this.siloContext = context;
            this.siloContextKey = contextKey;
            const applied = applyInterestContext(this.items, context, this.salt);
            for (const item of applied) this.seenIds.add(item.canonicalId);
            this.items = applied;
            this.requestUpdate('siloContext', null);
        } else if (context) {
            this.siloContext = context;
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
        this.items = mergeTimesUpPicks(this.items, fresh, this.siloContext, this.salt, signedIn, this.wireWeights);
        for (const item of this.items) this.seenIds.add(item.canonicalId);
        this.requestUpdate('siloPicks', null);
    }

    private async loadMore(): Promise<void> {
        if (this.loadingMore || this.loadingInitial || this.exhausted) return;
        const generation = this.generation;
        const snapshot = wireParams(this.instance, this.software, this.auth);
        this.loadingMore = true;
        this.requestUpdate('loadingMore', false);
        try {
            const sources = this.resolvedSources();
            const result = await this.readSourcePage(sources, snapshot);
            if (generation !== this.generation) return;
            this.sourceStates = result.states;
            this.appendItems(contextualizePage(result.items, this.siloContext, this.salt));
            this.exhausted = Object.values(result.states).every((state) => state.exhausted);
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

    onOpenSignal = (item: CanonicalItem): void => {
        this.recordSignal({ item, kind: 'open' });
    };

    private recordSignal(event: Parameters<typeof signalsFromEvent>[0]): void {
        const signals = signalsFromEvent(event);
        if (signals.length === 0) return;
        this.pendingSignals = coalesceSignals([...this.pendingSignals, ...signals], MAX_PENDING_SIGNALS);
        if (this.signalTimer === null) {
            this.signalTimer = setTimeout(() => {
                this.signalTimer = null;
                void this.flushSignals();
            }, SIGNAL_FLUSH_MS);
        }
    }

    private async flushSignals(): Promise<void> {
        const batch = this.pendingSignals;
        this.pendingSignals = [];
        if (batch.length === 0) return;
        if (this.submitSignals) {
            await this.submitSignals(batch).catch(() => false);
            return;
        }
        const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
        if (!token) return;
        const base = appConfig().apiBase || (typeof location === 'undefined' ? '' : `${location.origin}/eightball/api`);
        const deps = { base };
        const probe = await probeCompanion(deps);
        if (!probe.features.includes(WIRE_SIGNALS_FEATURE)) return;
        await submitWireSignals(deps, token, batch);
    }

    private observeCards(): void {
        if (typeof IntersectionObserver === 'undefined' || !this.listEl) return;
        this.viewObserver?.disconnect();
        this.viewObserver = new IntersectionObserver(
            (entries) => {
                const now = Date.now();
                if (this.dwellItemKey && now - this.dwellStart >= DWELL_MS) {
                    const dwelled = this.items.find((item) => item.canonicalId === this.dwellItemKey);
                    if (dwelled) this.recordSignal({ item: dwelled, kind: 'dwell' });
                    this.dwellItemKey = '';
                }
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const id = (entry.target as HTMLElement).dataset['canonicalId'] ?? '';
                    if (id) {
                        this.dwellItemKey = id;
                        this.dwellStart = now;
                    }
                }
            },
            { root: this, threshold: 0.5 },
        );
        for (const card of this.listEl.querySelectorAll<HTMLElement>('.wire-card')) {
            this.viewObserver.observe(card);
        }
    }

    refresh(): void {
        this.salt = freshSalt();
        this.doneVerse = false;
        this.verseEl?.reset();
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
            this.sourcesButton = make('button', 'wire-accounts-toggle', 'Accounts');
            this.sourcesButton.type = 'button';
            this.sourcesButton.setAttribute('aria-expanded', 'false');
            this.sourcesButton.setAttribute('aria-controls', 'wire-accounts-panel');
            this.sourcesButton.addEventListener('click', () => {
                this.sourcesPanel.hidden = !this.sourcesPanel.hidden;
                this.sourcesButton.setAttribute('aria-expanded', String(!this.sourcesPanel.hidden));
            });
            this.sourcesPanel = document.createElement('eb-wire-sources') as HTMLElement;
            this.sourcesPanel.id = 'wire-accounts-panel';
            this.sourcesPanel.hidden = true;
            header.appendChild(this.sourcesButton);
            this.verseEl = document.createElement('eb-wire-verse') as HTMLElement & {
                sources: CanonicalItem[];
                reset: () => void;
            };
            this.root.append(header, this.verseEl, this.sourcesPanel, this.listEl, this.moreEl);
            this.setContent(this.root);
            this.rendered = true;
            this.observeMore(this.moreEl);
        }
        if (!this.sentinel) this.observeMore(this.moreEl);
        const sourcesKey = this.sources.map((source) => `${source.id}:${source.software}:${source.auth}`).join('|');
        if (sourcesKey !== this.sourcesKey) {
            this.sourcesKey = sourcesKey;
            (this.sourcesPanel as unknown as { sources: string[] }).sources = this.sources.map((source) => source.id);
            this.generation++;
            this.loadingInitial = false;
            this.loadingMore = false;
            this.sourceStates = {};
            this.doneVerse = false;
            this.verseEl?.reset();
            this.loadedKey = '';
        }
        if (this.loadedKey !== this.paramsKey() && !this.loadingInitial && this.instance) {
            void this.loadInitial();
            return;
        }
        this.listEl.replaceChildren();
        for (const item of this.items) {
            const card = renderCard(this, item);
            card.dataset['canonicalId'] = item.canonicalId;
            this.listEl.appendChild(card);
        }
        this.observeCards();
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
