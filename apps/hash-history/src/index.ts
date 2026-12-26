export interface HashLocation {
    pathname: string;
    search: string;
    href: string;
}

export interface RouterHistory {
    location: HashLocation;
    push: (path: string) => void;
    replace: (path: string) => void;
    subscribe: (cb: (state: { location: HashLocation }) => void) => () => void;
    destroy?: () => void;
}

/** Hash history for subpath static apps. Routes live after #/ so a host path
 * like /times-up/ never interferes with client routing. */
export function createHashHistory(): RouterHistory {
    const listeners = new Set<(state: { location: HashLocation }) => void>();
    const notify = (): void => {
        const state = { location: readLocation() };
        for (const listener of listeners) listener(state);
    };
    if (typeof window !== 'undefined') window.addEventListener('hashchange', notify);

    return {
        get location(): HashLocation {
            return readLocation();
        },
        push(path: string): void {
            if (typeof window === 'undefined') return;
            const next = hashFor(path);
            if (window.location.hash === next) notify();
            else window.location.hash = next;
        },
        replace(path: string): void {
            if (typeof window === 'undefined') return;
            const next = hashFor(path);
            window.history.replaceState(
                window.history.state,
                '',
                `${window.location.pathname}${window.location.search}${next}`,
            );
            notify();
        },
        subscribe(cb: (state: { location: HashLocation }) => void): () => void {
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
        destroy(): void {
            if (typeof window !== 'undefined') window.removeEventListener('hashchange', notify);
            listeners.clear();
        },
    };
}

export function getHistory(): RouterHistory {
    if (!(globalThis as unknown as { __hashHistory?: RouterHistory }).__hashHistory) {
        (globalThis as unknown as { __hashHistory?: RouterHistory }).__hashHistory = createHashHistory();
    }
    return (globalThis as unknown as { __hashHistory: RouterHistory }).__hashHistory;
}

export interface BrowserHistoryLocation {
    pathname: string;
    search: string;
    href: string;
}

export interface BrowserRouterHistory {
    location: BrowserHistoryLocation;
    push: (path: string) => void;
    replace: (path: string) => void;
    subscribe: (cb: () => void) => () => void;
    destroy?: () => void;
}

export function createBrowserHistory(): BrowserRouterHistory {
    const listeners = new Set<() => void>();
    const notify = (): void => {
        for (const listener of listeners) listener();
    };
    if (typeof window !== 'undefined') window.addEventListener('popstate', notify);
    return {
        get location(): BrowserHistoryLocation {
            const path = typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search;
            const [pathname = '/', ...queryParts] = path.split('?');
            return { pathname, search: queryParts.length ? `?${queryParts.join('?')}` : '', href: path };
        },
        push(path: string): void {
            if (typeof window === 'undefined') return;
            window.history.pushState({}, '', path);
            notify();
        },
        replace(path: string): void {
            if (typeof window === 'undefined') return;
            window.history.replaceState({}, '', path);
            notify();
        },
        subscribe(cb: () => void): () => void {
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
        destroy(): void {
            if (typeof window !== 'undefined') window.removeEventListener('popstate', notify);
            listeners.clear();
        },
    };
}

function readLocation(): HashLocation {
    const raw = typeof window === 'undefined' ? '/' : window.location.hash.replace(/^#/, '') || '/';
    const hashIndex = raw.indexOf('#');
    const withoutFragment = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
    const [pathPart = '/', ...queryParts] = withoutFragment.split('?');
    const pathname = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
    const search = queryParts.length ? `?${queryParts.join('?')}` : '';
    return { pathname, search, href: raw };
}

function hashFor(path: string): string {
    const clean = path.startsWith('#') ? path.slice(1) : path;
    return `#${clean.startsWith('/') ? clean : `/${clean}`}`;
}
