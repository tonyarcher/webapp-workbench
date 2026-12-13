// Service-worker update checks for long-lived tabs. Hash routing never
// navigates, so without an explicit check an open tab would never discover
// a new build. The service only asks; failures keep the current build.
import { assert } from '../smoke-helpers';
import { checkForSwUpdate, startSwUpdateChecks } from '../../src/services/platform/sw-updates';

const globals = globalThis as Record<string, unknown>;
const priorNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const priorDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

function setGlobals(navigatorValue: unknown, documentValue: unknown): void {
    Object.defineProperty(globalThis, 'navigator', { value: navigatorValue, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: documentValue, configurable: true, writable: true });
}

function restoreGlobals(): void {
    if (priorNavigator) Object.defineProperty(globalThis, 'navigator', priorNavigator);
    else delete globals['navigator'];
    if (priorDocument) Object.defineProperty(globalThis, 'document', priorDocument);
    else delete globals['document'];
}

const flush = async (): Promise<void> => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.resolve();
};

export async function runSwUpdateTests(): Promise<void> {
    try {
        // ---- no DOM: nothing to ask, nothing breaks ----
        setGlobals(undefined, undefined);
        assert((await checkForSwUpdate()) === false, 'no navigator means no check');
        startSwUpdateChecks();
        assert(true, 'starting without a document is a no-op');

        // ---- unsupported or failing workers degrade to staying put ----
        setGlobals({}, undefined);
        assert((await checkForSwUpdate()) === false, 'a missing container means no check');
        setGlobals({ serviceWorker: {} }, undefined);
        assert((await checkForSwUpdate()) === false, 'a missing getRegistration means no check');
        setGlobals(
            {
                serviceWorker: {
                    getRegistration: async () => {
                        throw new Error('offline');
                    },
                },
            },
            undefined,
        );
        assert((await checkForSwUpdate()) === false, 'a rejected lookup keeps the current build');
        setGlobals({ serviceWorker: { getRegistration: async () => null } }, undefined);
        assert((await checkForSwUpdate()) === false, 'a missing registration keeps the current build');
        setGlobals({ serviceWorker: { getRegistration: async () => ({}) } }, undefined);
        assert((await checkForSwUpdate()) === false, 'a registration without update keeps the current build');

        let updates = 0;
        const checkingWorker = {
            getRegistration: async () => ({
                update: async () => {
                    updates += 1;
                },
            }),
        };
        setGlobals({ serviceWorker: checkingWorker }, undefined);
        assert((await checkForSwUpdate()) === true, 'a healthy check runs');
        assert(updates === 1, 'the check reaches the browser exactly once');

        let failingUpdates = 0;
        const failingWorker = {
            getRegistration: async () => ({
                update: async () => {
                    failingUpdates += 1;
                    throw new Error('offline');
                },
            }),
        };
        setGlobals({ serviceWorker: failingWorker }, undefined);
        assert((await checkForSwUpdate()) === false, 'a failed update keeps the current build');
        assert(failingUpdates === 1, 'the failed check still ran once');

        // ---- foregrounding checks once; concurrent foregrounding does not stack ----
        let foregroundChecks = 0;
        /** Read through a call: an `assert` on the variable would narrow its type. */
        const foregroundCheckCount = (): number => foregroundChecks;
        let releaseCheck: () => void = () => {};
        const gate = new Promise<void>((resolve) => {
            releaseCheck = resolve;
        });
        const listeners: Array<() => void> = [];
        const fakeDocument = {
            hidden: true,
            addEventListener: (_type: string, listener: () => void) => {
                listeners.push(listener);
            },
        };
        setGlobals(
            {
                serviceWorker: {
                    getRegistration: async () => ({
                        update: async () => {
                            foregroundChecks += 1;
                            await gate;
                        },
                    }),
                },
            },
            fakeDocument,
        );
        startSwUpdateChecks();
        assert(listeners.length === 1, 'starting observes visibility');
        listeners[0]!();
        assert(foregroundChecks === 0, 'a hidden tab never checks');
        fakeDocument.hidden = false;
        listeners[0]!();
        listeners[0]!();
        assert(foregroundChecks === 0, 'the check has not finished yet');
        await flush();
        assert(foregroundCheckCount() === 1, 'concurrent foregrounding produces a single check');
        releaseCheck();
        await flush();
        listeners[0]!();
        await flush();
        assert(foregroundCheckCount() === 2, 'a later foregrounding checks again');
    } finally {
        restoreGlobals();
    }
}
