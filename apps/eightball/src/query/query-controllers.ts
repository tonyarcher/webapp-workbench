import { InfiniteQueryObserver, QueryObserver } from '@tanstack/query-core';
import type {
    InfiniteData,
    InfiniteQueryObserverOptions,
    InfiniteQueryObserverResult,
    QueryKey,
    QueryObserverOptions,
    QueryObserverResult,
} from '@tanstack/query-core';
import type { ReactiveController, ReactiveControllerHost } from '../web-components/controller-types';
import { queryClient } from './query-client';

// ---- reactive query controllers ----

/**
 * Lit reactive controller subscribing to the module QueryClient.
 * Rebuilds the observer whenever the factory's queryKey changes.
 */
export class QueryController<TFnData, TData = TFnData, TError = Error> implements ReactiveController {
    protected observer: QueryObserver<TFnData, TError, TData, TData, QueryKey> | null = null;
    private result: QueryObserverResult<TData, TError> | null = null;
    private lastKey = '';
    private readonly host: ReactiveControllerHost;
    private readonly factory: () => QueryObserverOptions<TFnData, TError, TData, TData, QueryKey>;

    constructor(
        host: ReactiveControllerHost,
        factory: () => QueryObserverOptions<TFnData, TError, TData, TData, QueryKey>,
    ) {
        this.host = host;
        this.factory = factory;
        host.addController(this);
    }

    protected makeObserver(
        opts: QueryObserverOptions<TFnData, TError, TData, TData, QueryKey>,
    ): QueryObserver<TFnData, TError, TData, TData, QueryKey> {
        return new QueryObserver<TFnData, TError, TData, TData, QueryKey>(queryClient, opts);
    }

    hostConnected(): void {
        this.sync();
    }

    hostUpdate(): void {
        this.sync();
    }

    hostDisconnected(): void {
        this.observer?.destroy();
        this.observer = null;
    }

    private sync(): void {
        const opts = this.factory();
        const key = JSON.stringify(opts.queryKey);
        if (this.observer) {
            if (key !== this.lastKey) {
                this.observer.setOptions(opts);
                this.lastKey = key;
            }
            return;
        }
        this.lastKey = key;
        const observer = this.makeObserver(opts);
        this.observer = observer;
        observer.subscribe((result) => {
            this.result = result;
            this.host.requestUpdate();
        });
        this.result = observer.getCurrentResult();
    }

    get value(): QueryObserverResult<TData, TError> {
        if (!this.result) this.sync();
        return this.result as QueryObserverResult<TData, TError>;
    }

    refetch(): void {
        void this.observer?.refetch();
    }
}

/**
 * Automatic pages fetched beyond the first before paging needs an explicit
 * tap. Instance APIs rate-limit aggressive paging, and an endless auto-scroll
 * can get an account throttled or banned; three automatic pages (60 items
 * at the shared page size) is plenty before a deliberate Load more.
 * Derived from the query's own pageParams, so it resets per query key.
 */
const AUTO_PAGE_LIMIT = 3;

export class InfiniteQueryController<TFnData, TError = Error, TPageParam = number> extends QueryController<
    TFnData,
    InfiniteData<TFnData, TPageParam>,
    TError
> {
    constructor(
        host: ReactiveControllerHost,
        factory: () => InfiniteQueryObserverOptions<
            TFnData,
            TError,
            InfiniteData<TFnData, TPageParam>,
            QueryKey,
            TPageParam
        >,
    ) {
        super(
            host,
            factory as () => QueryObserverOptions<
                TFnData,
                TError,
                InfiniteData<TFnData, TPageParam>,
                InfiniteData<TFnData, TPageParam>,
                QueryKey
            >,
        );
    }

    protected override makeObserver(
        opts: QueryObserverOptions<
            TFnData,
            TError,
            InfiniteData<TFnData, TPageParam>,
            InfiniteData<TFnData, TPageParam>,
            QueryKey
        >,
    ): QueryObserver<TFnData, TError, InfiniteData<TFnData, TPageParam>, InfiniteData<TFnData, TPageParam>, QueryKey> {
        return new InfiniteQueryObserver<TFnData, TError, InfiniteData<TFnData, TPageParam>, QueryKey, TPageParam>(
            queryClient,
            opts as InfiniteQueryObserverOptions<
                TFnData,
                TError,
                InfiniteData<TFnData, TPageParam>,
                QueryKey,
                TPageParam
            >,
        );
    }

    fetchNextPage(force = false): void {
        const observer = this.observer as InfiniteQueryObserver<
            TFnData,
            TError,
            InfiniteData<TFnData, TPageParam>,
            QueryKey,
            TPageParam
        > | null;
        if (!observer) return;
        if (observer.getCurrentResult().isFetchingNextPage) return;
        if (!force && this.fetchedAutoPages >= AUTO_PAGE_LIMIT) return;
        void observer.fetchNextPage();
    }

    private get fetchedAutoPages(): number {
        return (this.value.data?.pageParams.length ?? 1) - 1;
    }

    /** True when automatic paging is braked and only an explicit tap proceeds. */
    get reachedAutoLimit(): boolean {
        return this.hasNextPage && this.fetchedAutoPages >= AUTO_PAGE_LIMIT;
    }

    get hasNextPage(): boolean {
        const result = this.value as unknown as InfiniteQueryObserverResult<InfiniteData<TFnData, TPageParam>, TError>;
        return !!result.hasNextPage;
    }

    get isFetchingNextPage(): boolean {
        const result = this.value as unknown as InfiniteQueryObserverResult<InfiniteData<TFnData, TPageParam>, TError>;
        return !!result.isFetchingNextPage;
    }
}
