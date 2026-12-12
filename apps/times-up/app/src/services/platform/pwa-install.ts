// PWA install affordance: captures beforeinstallprompt and exposes it.
// Installed state is also derived from display-mode/navigator.standalone
// so a relaunched installed app does not fall back to the install hint.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedByEvent = false;

interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function isInstalled(): boolean {
    if (installedByEvent) return true;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        if (window.matchMedia('(display-mode: standalone)').matches) return true;
    }
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & { standalone?: boolean };
    return nav.standalone === true;
}

export function installAvailable(): boolean {
    return deferredPrompt !== null && !isInstalled();
}

/** Test seam: clear event-captured state between isolated cases. */
export function resetInstallState(): void {
    deferredPrompt = null;
    installedByEvent = false;
}

export function captureInstallPrompt(): void {
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e as BeforeInstallPromptEvent;
    });
    window.addEventListener('appinstalled', () => {
        installedByEvent = true;
        deferredPrompt = null;
    });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (choice.outcome === 'accepted') installedByEvent = true;
    return choice.outcome;
}
