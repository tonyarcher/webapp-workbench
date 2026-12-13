import { VanillaElement, append, element as make } from '../vanilla-element';
import { fetchPostPage } from '../../query/query-fetch';
import type { FilteredPostPage } from '../../query/query-fetch';
import { chipsOf, pollOf } from '../../services/scroll-item';
import {
    condenseItem,
    dealWireHand,
    engagement,
    fetchSiloPicks,
    PICKS_TERM_LIMIT,
    topHashtags,
    wirePresetName,
} from '../../services/canonical/wire';
import { probeCompanion, rankWireCandidates } from '../../services/workbench/companion';
import { browserWorkbenchDeps, getWorkbenchAccessToken } from '../../services/workbench/workbench-auth';
import { appConfig, resolveIdentityBase } from '../../services/workbench/config';
import { compactNumber, timeAgo } from '../../services/format';
import { safeUrl } from '../../services/url';
import type { CanonicalItem, NsfwFilter, PostFeedType, PostSort, Software, WireWeights } from '../../types';
import styles from './wire-view.css?inline';

const POOL_TARGET_ITEMS = 150;
const POOL_CACHE_KEY = 'eightball.wire-pool.v1';
const POOL_CACHE_TTL_MS = 300_000;
const RANK_CANDIDATE_LIMIT = 12;
const JEV_FEATURE = 'wire-ranking';
const POOL_MAX_PAGES = 8;
const PULL_THRESHOLD_PX = 72;
const SPIN_DURATION_MS = 550;
const SPIN_TICK_MS = 70;
const PERCENT = 100;
const SPIN_AVATAR_COUNT = 5;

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

    private pool: CanonicalItem[] = [];
    private hand: CanonicalItem[] = [];
    private expandedId: string | null = null;
    private dealing = false;
    private spinIndex = 0;
    private spinTimer: ReturnType<typeof setInterval> | null = null;
    private error = '';
    private loadedKey = '';
    private pullStartY: number | null = null;

    private rendered = false;
    private root!: HTMLDivElement;
    private listEl!: HTMLDivElement;
    private presetEl: HTMLSpanElement | null = null;

    private paramsKey(): string {
        return this.snapshotKey(this.snapshotParams());
    }

    get instance(): string {
        return this._instance;
    }
    set instance(next: string) {
        if (this._instance === next) return;
        const old = this._instance;
        this._instance = next;
        this.requestUpdate('instance', old);
    }
    get feedType(): PostFeedType {
        return this._feedType;
    }
    set feedType(next: PostFeedType) {
        if (this._feedType === next) return;
        const old = this._feedType;
        this._feedType = next;
        this.requestUpdate('feedType', old);
    }
    get sort(): PostSort {
        return this._sort;
    }
    set sort(next: PostSort) {
        if (this._sort === next) return;
        const old = this._sort;
        this._sort = next;
        this.requestUpdate('sort', old);
    }
    get software(): Software {
        return this._software;
    }
    set software(next: Software) {
        if (this._software === next) return;
        const old = this._software;
        this._software = next;
        this.requestUpdate('software', old);
    }
    get nsfwFilter(): NsfwFilter {
        return this._nsfwFilter;
    }
    set nsfwFilter(next: NsfwFilter) {
        if (this._nsfwFilter === next) return;
        const old = this._nsfwFilter;
        this._nsfwFilter = next;
        this.requestUpdate('nsfwFilter', old);
    }
    get wireWeights(): WireWeights | null {
        return this._wireWeights;
    }
    set wireWeights(next: WireWeights | null) {
        if (this._wireWeights === next) return;
        const old = this._wireWeights;
        this._wireWeights = next;
        this.requestUpdate('wireWeights', old);
        // Re-deal from the current pool under the new weights (no refetch).
        if (this.pool.length > 0 && !this.dealing) {
            this.hand = dealWireHand(this.pool, Date.now(), next);
            this.expandedId = null;
            this.requestUpdate('redealt', null);
        }
    }
    get auth(): string {
        return this._auth;
    }
    set auth(next: string) {
        if (this._auth === next) return;
        const old = this._auth;
        this._auth = next;
        this.requestUpdate('auth', old);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.stopSpin();
        this.pullStartY = null;
    }

    private fetchPageWithParams(snapshot: WireParams, pageParam: number | string): Promise<FilteredPostPage> {
        if (this.fetchPage) return this.fetchPage(pageParam);
        return fetchPostPage(snapshot, pageParam);
    }

    /**
     * The Wire always deals from a hot pool: the All feed at Hot sort with no
     * NSFW filtering, whatever the feed settings say. A user filter like
     * "Only" would starve the hand; instance/software/auth stay the user's.
     */
    private snapshotParams(): WireParams {
        const snapshot: WireParams = {
            instance: this._instance,
            feedType: 'All',
            sort: 'Hot',
            software: this._software,
            nsfwFilter: 'Include',
            auth: this._auth,
        };
        return snapshot;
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

    private readPoolCache(key: string): CanonicalItem[] | null {
        try {
            const raw = sessionStorage.getItem(POOL_CACHE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw) as { key?: string; fetchedAt?: number; items?: CanonicalItem[] };
            if (parsed.key !== key || !parsed.items) return null;
            if (Date.now() - (parsed.fetchedAt ?? 0) >= POOL_CACHE_TTL_MS) return null;
            // Ranking scores are per-deal; never replay a stale jevScore.
            for (const item of parsed.items) delete item.extras['jevScore'];
            return parsed.items;
        } catch {
            return null;
        }
    }

    private writePoolCache(key: string, items: CanonicalItem[]): void {
        try {
            const snapshot = items.map((item) => {
                const copy = { ...item, extras: { ...item.extras } };
                delete copy.extras['jevScore'];
                return copy;
            });
            sessionStorage.setItem(POOL_CACHE_KEY, JSON.stringify({ key, fetchedAt: Date.now(), items: snapshot }));
        } catch {
            // Storage full/blocked: the pool simply refetches next pull.
        }
    }

    private async loadPool(snapshot: WireParams): Promise<void> {
        const cacheKey = this.snapshotKey(snapshot);
        const cached = this.readPoolCache(cacheKey);
        if (cached) {
            this.pool = cached;
            this.loadedKey = cacheKey;
            return;
        }
        const seen = new Set<string>();
        const merged: CanonicalItem[] = [];
        // Fetch deeper until the pool can actually deal: sparse feeds and
        // filtered pages both starve a fixed two-page pool.
        for (let page = 1; page <= POOL_MAX_PAGES; page++) {
            const result = await this.fetchPageWithParams(snapshot, page);
            for (const item of result.items) {
                if (!seen.has(item.canonicalId)) {
                    seen.add(item.canonicalId);
                    merged.push(item);
                }
            }
            if (result.items.length === 0 || merged.length >= POOL_TARGET_ITEMS) break;
        }
        // Times Up dispatches ride along from Silo (best-effort metadata):
        // any failure just deals from the fediverse pool alone.
        const siloItems = await fetchSiloPicks(this.siloBase(), topHashtags(merged, PICKS_TERM_LIMIT)).catch(() => []);
        for (const item of siloItems) {
            if (!seen.has(item.canonicalId)) {
                seen.add(item.canonicalId);
                merged.push(item);
            }
        }
        this.writePoolCache(cacheKey, merged);
        await this.applyWireRanking(merged).catch(() => {});
        this.pool = merged;
        this.loadedKey = this.snapshotKey(snapshot);
    }

    private prefersReducedMotion(): boolean {
        return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    private stopSpin(): void {
        if (this.spinTimer) {
            clearInterval(this.spinTimer);
            this.spinTimer = null;
        }
    }

    /** Deals a fresh hand; refetches the pool first. Called by Pull, pull-down, and the Wire nav re-tap. */
    async dealNewHand(): Promise<void> {
        if (this.dealing) return;
        this.dealing = true;
        this.error = '';
        this.requestUpdate('dealing', false);
        const spin = !this.prefersReducedMotion() && this.pool.length > 0;
        if (spin) {
            this.spinTimer = setInterval(() => {
                this.spinIndex++;
                this.requestUpdate('spin', this.spinIndex);
            }, SPIN_TICK_MS);
        }
        const snapshot = this.snapshotParams();
        try {
            await this.loadPool(snapshot);
            if (spin) await new Promise<void>((resolve) => setTimeout(resolve, SPIN_DURATION_MS));
            this.hand = dealWireHand(this.pool, Date.now(), this._wireWeights);
            this.expandedId = null;
        } catch (e) {
            this.error = e instanceof Error ? e.message : String(e);
            // Mark the attempted snapshot consumed so render does not retry
            // in a loop; the Pull button remains the manual retry. If the
            // live params moved on meanwhile, the key mismatch re-deals.
            this.loadedKey = this.snapshotKey(snapshot);
        } finally {
            this.stopSpin();
            this.dealing = false;
            this.requestUpdate('dealt', null);
        }
    }

    private readonly onPullClick = (): void => {
        void this.dealNewHand();
    };

    private readonly onPointerDown = (event: PointerEvent): void => {
        // Pull-to-refresh is a touch gesture: mouse drags use the Pull
        // button, interactive targets keep their own clicks, and a pull
        // only arms at the top of the page (never mid-scroll).
        if (event.pointerType === 'mouse') return;
        if (this.scrollTop > 0) return;
        if (typeof window !== 'undefined' && window.scrollY > 0) return;
        const target = event.target instanceof Element ? event.target : (event.target as Node | null)?.parentElement;
        if (target?.closest?.('button, a, input, select')) return;
        this.pullStartY = event.clientY;
    };

    private readonly onPointerMove = (event: PointerEvent): void => {
        if (this.pullStartY === null || this.dealing) return;
        if (event.clientY - this.pullStartY > PULL_THRESHOLD_PX) {
            this.pullStartY = null;
            void this.dealNewHand();
        }
    };

    private readonly onPointerUp = (): void => {
        this.pullStartY = null;
    };

    /**
     * Optional Jev pass (S7/P2 slot): when the companion advertises
     * wire-ranking and a workbench session exists, score the top pool items
     * as story continuations of the engagement hook. Scores land in
     * extras.jevScore and feed dealer engagement; any failure leaves the
     * deterministic hand untouched.
     */
    private async applyWireRanking(pool: CanonicalItem[]): Promise<void> {
        if (pool.length < 2) return;
        const deps = { base: this.companionBase() };
        if (!deps.base) return;
        const probe = await probeCompanion(deps).catch(() => null);
        if (!probe?.available || !probe.features.includes(JEV_FEATURE)) return;
        const token = await getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
        if (!token) return;
        const ranked = [...pool].sort((a, b) => engagement(b) - engagement(a));
        const hook = ranked[0];
        if (!hook) return;
        const candidates = ranked.slice(1, RANK_CANDIDATE_LIMIT + 1);
        const scores = await rankWireCandidates(
            deps,
            token,
            condenseItem(hook),
            candidates.map((item) => ({ id: item.canonicalId, text: condenseItem(item) })),
        );
        for (const item of candidates) {
            const score = scores.get(item.canonicalId);
            if (score !== undefined) item.extras['jevScore'] = score;
        }
    }

    private companionBase(): string {
        return appConfig().apiBase || (typeof location === 'undefined' ? '' : location.origin + '/eightball/api');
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

    private handleLabel(item: CanonicalItem): string {
        if (item.software === 'mastodon') return `@${item.author.address || item.author.name}`;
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

    private renderSpin(): HTMLElement {
        const row = make('div', 'wire-spin');
        row.setAttribute('aria-hidden', 'true');
        for (let i = 0; i < SPIN_AVATAR_COUNT; i++) {
            const item = this.pool[(this.spinIndex + i) % Math.max(1, this.pool.length)];
            row.appendChild(item ? this.avatarFor(item) : make('span', 'wire-avatar wire-avatar-initial', '?'));
        }
        return row;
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
            const total = poll.options.reduce((sum, option) => sum + option.votes, 0);
            const pollEl = make('div', 'wire-poll');
            pollEl.setAttribute('role', 'group');
            pollEl.setAttribute('aria-label', 'Poll results');
            poll.options.forEach((option, index) => {
                const percent = total > 0 ? Math.round((option.votes / total) * PERCENT) : 0;
                const voted = poll.votedIndices.includes(index);
                append(pollEl, make('div', 'wire-poll-row', `${voted ? '✓ ' : ''}${option.title} — ${percent}%`));
            });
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
            const anchor = make('a', 'wire-original', 'Open original ↗');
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
        const text = make('p', 'wire-text', condenseItem(item));
        const foot = make('div', 'wire-card-foot');
        const stats = `${compactNumber(item.counts.upvotes ?? item.counts.favourites ?? 0)} · ${compactNumber(item.counts.replies ?? 0)} comments`;
        append(foot, make('span', 'wire-stats', stats));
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
            const title = make('h2', 'wire-title', 'The Wire');
            const preset = make('span', 'wire-preset', '');
            this.presetEl = preset;
            title.appendChild(preset);
            const pull = make('button', 'wire-pull', 'Pull');
            pull.type = 'button';
            pull.addEventListener('click', this.onPullClick);
            append(header, title, pull);
            this.listEl = make('div', 'wire-list');
            this.root.append(header, this.listEl);
            this.root.addEventListener('pointerdown', this.onPointerDown);
            this.root.addEventListener('pointermove', this.onPointerMove);
            this.root.addEventListener('pointerup', this.onPointerUp);
            this.root.addEventListener('pointercancel', this.onPointerUp);
            this.setContent(this.root);
            this.rendered = true;
        }
        if (this.loadedKey !== this.paramsKey() && !this.dealing && this._instance) {
            void this.dealNewHand();
            return;
        }
        this.listEl.replaceChildren();
        if (this.dealing) {
            this.listEl.setAttribute('aria-busy', 'true');
            if (this.pool.length > 0) this.listEl.appendChild(this.renderSpin());
        } else {
            this.listEl.removeAttribute('aria-busy');
            if (this.error) {
                this.listEl.appendChild(make('p', 'wire-error', this.error));
            } else if (this.hand.length === 0 && this.loadedKey === this.paramsKey()) {
                this.listEl.appendChild(make('p', 'wire-empty', 'No dispatches to deal yet. Pull to try again.'));
            }
            for (const item of this.hand) this.listEl.appendChild(this.renderCard(item));
        }
    }
}

customElements.define('eb-wire-view', WireView);

declare global {
    interface HTMLElementTagNameMap {
        'eb-wire-view': WireView;
    }
}
