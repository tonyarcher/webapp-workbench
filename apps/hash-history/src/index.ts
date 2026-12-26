export interface RouterHistory { location: { pathname: string }; push: (path: string) => void; subscribe: (cb: () => void) => () => void; }

export function createHashHistory(): RouterHistory {
    const listeners = new Set<() => void>();
    const notify = () => { for (const l of listeners) l(); };
    if (typeof window !== 'undefined') window.addEventListener('hashchange', notify);
    return {
        get location() { return { pathname: (typeof window !== 'undefined' ? (window.location.hash.replace(/^#/, '') || '/') : '/') }; },
        push(path: string) { if (typeof window !== 'undefined') window.location.hash = path; },
        subscribe(cb: () => void) { listeners.add(cb); return () => listeners.delete(cb); },
    };
}

export function getHistory(): RouterHistory {
    if (!(globalThis as any).__hashHistory) (globalThis as any).__hashHistory = createHashHistory();
    return (globalThis as any).__hashHistory;
}
