// Service-worker update checks.
//
// Hash routing never navigates, so an open tab would otherwise never discover
// a new build: the browser only checks for an update on navigation (or at
// most once a day). The generated worker already activates immediately
// (skipWaiting), prunes old caches, claims clients, and the app reloads on
// controller change, so all that is missing is asking for the check when the
// tab returns to the foreground.

type SwRegistrationLike = {
    update?: unknown;
};

type SwContainerLike = {
    getRegistration?: unknown;
};

function swContainer(): SwContainerLike | null {
    if (typeof navigator === 'undefined') return null;
    const worker = (navigator as Navigator & { serviceWorker?: unknown }).serviceWorker;
    if (!worker || typeof worker !== 'object') return null;
    return worker as SwContainerLike;
}

/**
 * Ask the registration for a new build. Resolves true when a check ran.
 * Offline, unsupported, and failing checks all resolve false and keep the
 * current build running: an update check must never break the open app.
 */
export async function checkForSwUpdate(): Promise<boolean> {
    try {
        const getRegistration = swContainer()?.getRegistration;
        if (typeof getRegistration !== 'function') return false;
        const reg = (await (getRegistration as () => Promise<unknown>)()) as SwRegistrationLike | null;
        if (!reg || typeof reg.update !== 'function') return false;
        await (reg.update as () => Promise<unknown>)();
        return true;
    } catch {
        return false;
    }
}

let checking = false;

function onVisibilityChange(): void {
    if (typeof document === 'undefined' || document.hidden || checking) return;
    checking = true;
    void checkForSwUpdate().finally(() => {
        checking = false;
    });
}

/**
 * Check for a new build each time the tab returns to the foreground. Safe to
 * call repeatedly; concurrent foregrounding still produces a single check.
 */
export function startSwUpdateChecks(): void {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    document.addEventListener('visibilitychange', onVisibilityChange);
}
