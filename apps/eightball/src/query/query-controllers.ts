import { InfiniteQueryObserver, QueryObserver } from 'query-client';
import type { ReactiveController, ReactiveControllerHost } from '../web-components/controller-types';
import { queryClient } from './query-client';

export class QueryController implements ReactiveController {
    protected observer: any = null;
    private result: any = null;
    private lastKey = '';
    private readonly host: ReactiveControllerHost;
    private readonly factory: () => any;

    constructor(host: ReactiveControllerHost, factory: () => any) {
        this.host = host;
        this.factory = factory;
        host.addController(this);
    }

    protected makeObserver(opts: any): any {
        return new QueryObserver(queryClient, opts);
    }

    hostConnected(): void {
        this.sync();
    }
    hostUpdate(): void {
        this.sync();
    }
    hostDisconnected(): void {
        this.observer?.destroy?.();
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
        observer.subscribe((result: any) => {
            this.result = result;
            this.host.requestUpdate();
        });
        this.result = observer.getCurrentResult();
    }

    get value(): any {
        if (!this.result) this.sync();
        return this.result;
    }

    refetch(): void {
        void this.observer?.ensure?.();
    }
}

const AUTO_PAGE_LIMIT = 3;

export class InfiniteQueryController extends QueryController {
    constructor(host: ReactiveControllerHost, factory: () => any) {
        super(host, factory as any);
    }

    protected override makeObserver(opts: any): any {
        return new InfiniteQueryObserver(queryClient, opts);
    }

    fetchNextPage(force = false): void {
        const observer = this.observer;
        if (!observer) return;
        if (observer.isFetchingNextPage) return;
        if (!force && this.fetchedAutoPages >= AUTO_PAGE_LIMIT) return;
        void observer.fetchNextPage();
    }

    private get fetchedAutoPages(): number {
        return (this.value?.data?.pageParams?.length ?? 1) - 1;
    }

    get reachedAutoLimit(): boolean {
        return this.hasNextPage && this.fetchedAutoPages >= AUTO_PAGE_LIMIT;
    }

    get hasNextPage(): boolean {
        return !!this.value?.hasNextPage;
    }

    get isFetchingNextPage(): boolean {
        return !!this.value?.isFetchingNextPage;
    }
}
