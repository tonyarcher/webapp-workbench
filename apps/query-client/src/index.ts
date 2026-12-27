/**
 * Minimal local query cache replacing @tanstack/query-core. Times Up only
 * uses a small subset: keyed cache, stale-time reuse, single-flight fetches,
 * explicit invalidation/cancellation, and observers that repaint controllers
 * when data changes. No background intervals, no focus refetch, no timers
 * outliving the page.
 */
export type QueryKey = readonly unknown[];

export interface QueryState<T = unknown> {
    data: T | undefined;
    error: Error | undefined;
    isInvalidated: boolean;
    dataUpdatedAt: number;
    status: 'idle' | 'loading' | 'success' | 'error';
}

export interface QueryResult<T = unknown> {
    data: T | undefined;
    error: Error | null;
    isPending: boolean;
    isFetching: boolean;
    isInvalidated: boolean;
}

export interface QueryObserverResult<T = unknown, E = Error> {
    data: T | undefined;
    error: E | null;
    isPending: boolean;
    isFetching: boolean;
    isInvalidated: boolean;
    isError: boolean;
    isSuccess: boolean;
}

export interface QueryOptions<T = unknown> {
    queryKey: QueryKey;
    queryFn?: () => Promise<T> | T;
    staleTime?: number;
}

interface QueryEntry {
    key: QueryKey;
    state: QueryState;
    generation: number;
    inFlight: Promise<unknown> | null;
    observers: Set<QueryObserver<unknown>>;
}

const DEFAULT_STALE_TIME_MS = 300_000;
const DEFAULT_GC_TIME_MS = 300_000;

type CacheEvent = { type: 'added' | 'updated' | 'removed'; query: { queryKey: QueryKey; state: QueryState } };
type CacheListener = (event: CacheEvent) => void;

function matchesPrefix(key: QueryKey, prefix: QueryKey): boolean {
    return prefix.every((part, index) => key[index] === part);
}

export class QueryClient {
    private entries = new Map<string, QueryEntry>();
    private cacheListeners = new Set<CacheListener>();
    private defaults: { queries: { staleTime: number; gcTime: number; retry: number; refetchOnWindowFocus: false } };

    constructor(options?: {
        defaultOptions?: { queries?: Partial<{ staleTime: number; gcTime: number; retry: number }> };
    }) {
        const queries = options?.defaultOptions?.queries;
        this.defaults = {
            queries: {
                staleTime: queries?.staleTime ?? DEFAULT_STALE_TIME_MS,
                gcTime: queries?.gcTime ?? DEFAULT_GC_TIME_MS,
                retry: queries?.retry ?? 1,
                refetchOnWindowFocus: false,
            },
        };
    }

    getDefaultOptions() {
        return this.defaults;
    }

    setDefaultOptions(options: { queries?: Partial<{ staleTime: number; gcTime: number; retry: number }> }): void {
        if (options.queries) this.defaults.queries = { ...this.defaults.queries, ...options.queries };
    }

    getQueryCache() {
        return {
            findAll: (filter: { queryKey?: QueryKey } = {}) =>
                [...this.entries.values()]
                    .filter((entry) => !filter.queryKey || matchesPrefix(entry.key, filter.queryKey))
                    .map((entry) => ({ queryKey: entry.key, state: entry.state })),
            subscribe: (listener: CacheListener) => {
                this.cacheListeners.add(listener);
                return () => this.cacheListeners.delete(listener);
            },
        };
    }

    private emit(type: CacheEvent['type'], entry: QueryEntry): void {
        const event: CacheEvent = { type, query: { queryKey: entry.key, state: entry.state } };
        for (const listener of this.cacheListeners) listener(event);
    }

    private notify(entry: QueryEntry): void {
        for (const observer of entry.observers) observer.notify();
    }

    /** Internal: obtain or create the entry for a key. */
    _getOrCreate(key: QueryKey): { entry: QueryEntry; added: boolean } {
        const id = JSON.stringify(key);
        const found = this.entries.get(id);
        if (found) return { entry: found, added: false };
        const entry: QueryEntry = {
            key,
            state: { data: undefined, error: undefined, isInvalidated: false, dataUpdatedAt: 0, status: 'idle' },
            generation: 0,
            inFlight: null,
            observers: new Set(),
        };
        this.entries.set(id, entry);
        return { entry, added: true };
    }

    getQueryData<T = unknown>(key: QueryKey): T | undefined {
        return this.entries.get(JSON.stringify(key))?.state.data as T | undefined;
    }

    getQueryState<T = unknown>(key: QueryKey): QueryState<T> | undefined {
        return this.entries.get(JSON.stringify(key))?.state as QueryState<T> | undefined;
    }

    setQueryData<T = unknown>(
        key: QueryKey,
        value: T | ((previous: T | undefined) => T | undefined),
        _options?: unknown,
    ): void {
        const { entry, added } = this._getOrCreate(key);
        const previous = entry.state.data as T | undefined;
        const next = typeof value === 'function' ? (value as (prev: T | undefined) => T)(previous) : value;
        entry.generation += 1;
        entry.state = {
            data: next,
            error: undefined,
            isInvalidated: false,
            dataUpdatedAt: Date.now(),
            status: 'success',
        };
        if (added) this.emit('added', entry);
        else this.emit('updated', entry);
        this.notify(entry);
    }

    async cancelQueries(filter: { queryKey?: QueryKey } = {}): Promise<void> {
        for (const entry of this.entries.values()) {
            if (!filter.queryKey || matchesPrefix(entry.key, filter.queryKey)) {
                entry.generation += 1;
                // Drop the canceled flight so the next invalidation can start a
                // fresh fetch immediately instead of joining the stale one.
                entry.inFlight = null;
            }
        }
    }

    async invalidateQueries(filter: { queryKey?: QueryKey } = {}): Promise<void> {
        const targets: QueryEntry[] = [];
        for (const entry of this.entries.values()) {
            if (filter.queryKey && !matchesPrefix(entry.key, filter.queryKey)) continue;
            // Supersede any flight in progress: its result must not clear the
            // invalidation, and active observers must start a fresh fetch.
            entry.generation += 1;
            entry.inFlight = null;
            entry.state = { ...entry.state, isInvalidated: true };
            this.emit('updated', entry);
            this.notify(entry);
            if (entry.observers.size) targets.push(entry);
        }
        await Promise.allSettled(targets.map((entry) => this.runActiveFetch(entry)));
    }

    removeQueries(_filter: { queryKey?: QueryKey } = {}): void {
        this.clear();
    }

    clear(): void {
        const entries = [...this.entries.values()];
        for (const entry of entries) entry.generation += 1;
        this.entries.clear();
        for (const entry of entries) {
            this.emit('removed', entry);
            this.notify(entry);
        }
    }

    private isFresh(entry: QueryEntry, staleTime: number): boolean {
        return (
            entry.state.data !== undefined &&
            !entry.state.isInvalidated &&
            entry.state.status === 'success' &&
            Date.now() - entry.state.dataUpdatedAt < staleTime
        );
    }

    async fetchQuery<T = unknown>(options: QueryOptions<T>): Promise<T> {
        const { entry, added } = this._getOrCreate(options.queryKey);
        if (added) this.emit('added', entry);
        const staleTime = options.staleTime ?? this.defaults.queries.staleTime;
        if (this.isFresh(entry, staleTime)) return entry.state.data as T;
        if (entry.inFlight) return entry.inFlight as Promise<T>;
        if (!options.queryFn) return entry.state.data as T;
        return this._executeFetch(entry, options.queryFn) as Promise<T>;
    }

    /** Internal: run one single-flight fetch with the configured retry count. */
    async _executeFetch(entry: QueryEntry, queryFn: () => unknown): Promise<unknown> {
        const generation = entry.generation;
        const retry = this.defaults.queries.retry;
        entry.inFlight = (async () => {
            let lastError: unknown;
            for (let attempt = 0; attempt <= retry; attempt++) {
                if (generation !== entry.generation) throw new Error('query canceled');
                try {
                    const data = await queryFn();
                    if (generation !== entry.generation) throw new Error('query canceled');
                    entry.state = {
                        data,
                        error: undefined,
                        isInvalidated: false,
                        dataUpdatedAt: Date.now(),
                        status: 'success',
                    };
                    this.emit('updated', entry);
                    this.notify(entry);
                    return data;
                } catch (err) {
                    if (generation !== entry.generation) throw err;
                    lastError = err;
                }
            }
            entry.state = {
                ...entry.state,
                error: lastError instanceof Error ? lastError : new Error(String(lastError)),
                status: 'error',
            };
            this.emit('updated', entry);
            this.notify(entry);
            throw lastError;
        })();
        try {
            return await entry.inFlight;
        } finally {
            if (entry.generation === generation) entry.inFlight = null;
        }
    }

    private async runActiveFetch(entry: QueryEntry): Promise<void> {
        const observer = [...entry.observers][0];
        if (!observer) return;
        await observer.ensure();
    }

    /** Internal: observers register/unregister so active queries refetch on invalidation. */
    attach(entry: QueryEntry, observer: QueryObserver<unknown>): void {
        entry.observers.add(observer);
    }

    detach(entry: QueryEntry, observer: QueryObserver<unknown>): void {
        entry.observers.delete(observer);
    }
}

export class QueryObserver<T = unknown, E = Error> {
    private client!: QueryClient;
    private options: QueryOptions<T>;
    private listeners = new Set<(result: QueryObserverResult<unknown, Error>) => void>();

    constructor(client: QueryClient, options: QueryOptions<T>) {
        this.client = client;
        this.options = options;
    }

    getCurrentResult(): QueryObserverResult<T, E> {
        const state = this.client.getQueryState(this.options.queryKey);
        return {
            data: state?.data as T | undefined,
            error: (state?.error ?? null) as E | null,
            isPending: state?.status === 'idle' || state?.status === 'loading',
            isFetching: state?.status === 'loading',
            isInvalidated: state?.isInvalidated ?? false,
            isError: state?.status === 'error',
            isSuccess: state?.status === 'success',
        };
    }

    subscribe(listener: (result: QueryObserverResult<T, E>) => void): () => void {
        const wrapped = (result: QueryObserverResult<unknown, Error>): void =>
            listener(result as QueryObserverResult<T, E>);
        this.listeners.add(wrapped);
        const { entry } = this.client._getOrCreate(this.options.queryKey);
        this.client.attach(entry, this as QueryObserver<unknown, Error>);
        void this.ensure().catch(() => {});
        return () => {
            this.listeners.delete(wrapped);
            this.client.detach(entry, this as QueryObserver<unknown, Error>);
        };
    }

    setOptions(options: QueryOptions<T>): void {
        const oldKey = JSON.stringify(this.options.queryKey);
        const newKey = JSON.stringify(options.queryKey);
        this.options = options;
        if (oldKey === newKey) return;
        const previous = this.client._getOrCreate(JSON.parse(oldKey) as QueryKey).entry;
        this.client.detach(previous, this as QueryObserver<unknown, Error>);
        const { entry } = this.client._getOrCreate(options.queryKey);
        this.client.attach(entry, this as QueryObserver<unknown, Error>);
        // Defer so hostUpdate/performUpdate cannot be re-entered synchronously.
        if (this.listeners.size) {
            queueMicrotask(() => {
                if (this.listeners.size) void this.ensure().catch(() => {});
            });
        }
    }

    /** Internal: fetch when subscribed and the cache is empty, stale, or invalidated. */
    async ensure(): Promise<void> {
        const { entry } = this.client._getOrCreate(this.options.queryKey);
        const staleTime = this.options.staleTime ?? this.client.getDefaultOptions().queries.staleTime;
        const stale =
            entry.state.data === undefined ||
            entry.state.isInvalidated ||
            entry.state.status === 'error' ||
            Date.now() - entry.state.dataUpdatedAt >= staleTime;
        if (stale && !entry.inFlight && this.options.queryFn) {
            await this.client._executeFetch(entry, this.options.queryFn).catch(() => {});
        }
        this.notify();
    }

    notify(): void {
        const result = this.getCurrentResult();
        for (const listener of this.listeners) listener(result as QueryObserverResult<unknown, Error>);
    }
}

export interface InfiniteData<TData = unknown, TPageParam = unknown> {
    pages: TData[];
    pageParams: TPageParam[];
}

export class InfiniteQueryObserver<TData = unknown, TError = Error, TPageParam = number> {
    private client: QueryClient;
    private options: any;
    private attachedEntry: QueryEntry | null = null;
    private listeners = new Set<any>();
    private pageParams: TPageParam[] = [];
    private pages: TData[] = [];
    private fetching = false;
    private error: TError | null = null;

    constructor(client: QueryClient, options: any) {
        this.client = client;
        this.options = options;
        this.loadFromCache();
    }

    /** Seed/reload local page state from the shared cache for this key. */
    private loadFromCache(): void {
        this.error = null;
        this.fetching = false;
        const cached = this.client.getQueryData<InfiniteData<TData, TPageParam>>(this.options.queryKey);
        if (cached?.pages?.length) {
            this.pages = cached.pages;
            this.pageParams = cached.pageParams ?? [this.options.initialPageParam ?? 1];
        } else {
            this.pages = [];
            this.pageParams = [];
        }
    }

    getCurrentResult(): any {
        const cached = this.client.getQueryData<InfiniteData<TData, TPageParam>>(this.options.queryKey);
        const pages = cached?.pages?.length ? cached.pages : this.pages;
        return {
            data: pages.length ? { pages, pageParams: cached?.pageParams ?? this.pageParams } : undefined,
            error: this.error,
            isPending: pages.length === 0 && !this.error,
            isFetching: this.fetching,
            isInvalidated: false,
            isError: !!this.error,
            isSuccess: pages.length > 0,
            status: pages.length > 0 ? 'success' : this.error ? 'error' : 'pending',
            fetchStatus: this.fetching ? 'fetching' : 'idle',
            hasNextPage: this.hasNextPage,
            isFetchingNextPage: this.fetching,
        };
    }

    async ensure(): Promise<void> {
        const cached = this.client.getQueryData<InfiniteData<TData, TPageParam>>(this.options.queryKey);
        if (cached?.pages?.length) {
            this.pages = cached.pages;
            this.pageParams = cached.pageParams ?? this.pageParams;
            this.error = null;
            this.notify();
            return;
        }
        if (this.pages.length === 0) await this.fetchNextPage();
    }

    async fetchNextPage(): Promise<void> {
        if (this.fetching) return;
        const lastPage = this.pages[this.pages.length - 1]!;
        const nextParam =
            this.pages.length === 0
                ? (this.options.initialPageParam ?? 1)
                : this.options.getNextPageParam(lastPage, this.pages);
        if (nextParam === undefined && this.pages.length > 0) return;
        const param = nextParam ?? this.options.initialPageParam ?? 1;
        this.fetching = true;
        this.notify();
        try {
            const page = await this.options.queryFn({ pageParam: param });
            this.pages = [...this.pages, page];
            this.pageParams = [...this.pageParams, param];
            this.client.setQueryData(this.options.queryKey, {
                pages: this.pages,
                pageParams: this.pageParams,
            });
            this.error = null;
        } catch (e) {
            this.error = e as TError;
        } finally {
            this.fetching = false;
            this.notify();
        }
    }

    get hasNextPage(): boolean {
        const cached = this.client.getQueryData<InfiniteData<TData, TPageParam>>(this.options.queryKey);
        const pages = cached?.pages?.length ? cached.pages : this.pages;
        if (pages.length === 0) return true;
        return this.options.getNextPageParam(pages[pages.length - 1], pages) !== undefined;
    }

    get isFetchingNextPage(): boolean {
        return this.fetching;
    }

    subscribe(listener: any): () => void {
        this.listeners.add(listener);
        this.attachToKey();
        void this.ensure().catch(() => {});
        return () => {
            this.listeners.delete(listener);
            if (this.attachedEntry) {
                this.client.detach(this.attachedEntry, this as unknown as QueryObserver<unknown>);
                this.attachedEntry = null;
            }
        };
    }

    private attachToKey(): void {
        if (this.attachedEntry) this.client.detach(this.attachedEntry, this as unknown as QueryObserver<unknown>);
        const { entry } = this.client._getOrCreate(this.options.queryKey);
        this.client.attach(entry, this as unknown as QueryObserver<unknown>);
        this.attachedEntry = entry;
    }

    setOptions(options: any): void {
        const oldKey = JSON.stringify(this.options.queryKey);
        this.options = options;
        if (oldKey !== JSON.stringify(options.queryKey)) {
            if (this.attachedEntry) this.attachToKey();
            this.loadFromCache();
        }
        this.notify();
    }

    notify(): void {
        const result = this.getCurrentResult();
        for (const l of this.listeners) l(result);
    }

    destroy(): void {
        this.listeners.clear();
    }
}
