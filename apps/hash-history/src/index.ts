export interface RouterHistory { location: { pathname: string }; push: (path: string) => void; replace: (path: string) => void; subscribe: (cb: () => void) => () => void; destroy?: () => void; }

export function createHashHistory(): RouterHistory {
    const listeners = new Set<() => void>();
    const notify = () => { for (const l of listeners) l(); };
    if (typeof window !== 'undefined') window.addEventListener('hashchange', notify);
    return {
        get location() { return { pathname: (typeof window !== 'undefined' ? (window.location.hash.replace(/^#/, '') || '/') : '/') }; },
        push(path: string) { if (typeof window !== 'undefined') window.location.hash = path; },
        replace(path: string) { if (typeof window !== 'undefined') { window.location.replace('#' + path); } },
        subscribe(cb: () => void) { listeners.add(cb); return () => listeners.delete(cb); },
    };
}

export function getHistory(): RouterHistory {
    if (!(globalThis as any).__hashHistory) (globalThis as any).__hashHistory = createHashHistory();
    return (globalThis as any).__hashHistory;
}


export function createBrowserHistory(): RouterHistory {
    const listeners = new Set<() => void>();
    const notify = () => { for (const l of listeners) l(); };
    if (typeof window !== 'undefined') window.addEventListener('popstate', notify);
    return {
        get location() { return { pathname: (typeof window !== 'undefined' ? window.location.pathname : '/') }; },
        push(path: string) { if (typeof window !== 'undefined') { window.history.pushState({}, '', path); notify(); } },
        replace(path: string) { if (typeof window !== 'undefined') { window.history.replaceState({}, '', path); notify(); } },
        subscribe(cb: () => void) { listeners.add(cb); return () => listeners.delete(cb); },
    };
}
