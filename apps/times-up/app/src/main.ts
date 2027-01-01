import './services/storage/storage-migration';
import './web-components/shared-view/shared-view';
import './web-components/app-shell/app-shell';
import './web-components/source-list/source-list';
import './web-components/article-list/article-list';
import './web-components/article-view/article-view';
import './web-components/brief-view/brief-view';
import './web-components/front-page/front-page';
import './web-components/today-view/today-view';
import './web-components/alerts-view/alerts-view';
import './web-components/health-view/health-view';
import './web-components/search-view/search-view';
import './web-components/today-menu/today-menu';
import './web-components/settings-view/settings-view';
import './web-components/feed-menu/feed-menu';
import './web-components/folder-menu/folder-menu';
import './styles/global.css';
import './styles/accents.css';
import { initTheme } from './packages/core/theme';
import { applyReaderMode, loadReaderMode } from './services/reading/reader-mode';
import { currentAccountId, finishLoginFromCallback } from './services/auth';
import { parseAppConfig, setAppConfig } from './services/config';
import { setActiveAccount } from './db/db';
import { recomputeHotIfNeeded } from './db/db-query';
import { captureInstallPrompt } from './services/platform/pwa-install';

// The runtime config must be in place before anything resolves an API or
// identity URL — including the OAuth callback below. The entry point owns this
// DOM read so `src/services/` stays free of DOM.
setAppConfig(parseAppConfig(document.getElementById('app-config')?.textContent ?? ''));

// An OAuth callback (?code&state) must become tokens before anything reads
// auth state, so the exchange runs before the shell boots. The shell already
// upgraded during imports, so both outcomes are delivered as events it
// listens for: success re-reads the session, failure shows the reason.
const loggedIn = await finishLoginFromCallback().catch((err: unknown) => {
    const message = err instanceof Error && err.message ? err.message : 'Sign-in failed';
    window.dispatchEvent(new CustomEvent('times-up-auth-error', { detail: message }));
    return false;
});
setActiveAccount(currentAccountId());
if (loggedIn) window.dispatchEvent(new CustomEvent('times-up-auth-changed'));

initTheme();
applyReaderMode(loadReaderMode());
// A sign-out in another tab can close IndexedDB during this best-effort maintenance.
void recomputeHotIfNeeded().catch(() => {});
captureInstallPrompt();

const OLD_SW_RELOAD_KEY = 'times-up:old-sw-reload';

// The app no longer uses a service worker: all API calls go straight to the
// network. Unregister any worker left over from an earlier build so stale
// caches and fetch handlers cannot hide responses.
if ('serviceWorker' in navigator) {
    // Only unregister Times Up's own scope: other apps share this origin.
    // Derive it from the bundle URL, since the publish step rewrites /assets
    // under the /times-up/ subpath after Vite has baked BASE_URL as '/'.
    const ownScope = new URL('../', import.meta.url).href;
    // Await the unregister before reloading: otherwise the navigation starts
    // with the old registration still active and stays controlled.
    await navigator.serviceWorker
        .getRegistrations()
        .then((registrations) =>
            Promise.all(registrations.filter((r) => r.scope === ownScope).map((r) => r.unregister())),
        )
        .catch(() => {});
    // A controlled tab keeps running the old fetch handler until it reloads;
    // reload once so its cached responses cannot mask the live API.
    const controller = navigator.serviceWorker.controller;
    if (controller?.scriptURL.includes('/sw.js') && controller.scriptURL.startsWith(ownScope)) {
        try {
            if (sessionStorage.getItem(OLD_SW_RELOAD_KEY) !== '1') {
                sessionStorage.setItem(OLD_SW_RELOAD_KEY, '1');
                window.location.reload();
            }
        } catch {
            // Storage blocked; the unregister still applies on the next load.
        }
    }
}
// Clear caches left by the old service worker, preserving the user's saved
// offline pack (times-up-offline-pack) and other apps' caches.
if (typeof caches !== 'undefined') {
    void caches
        .keys()
        .then((keys) =>
            Promise.all(
                keys
                    .filter(
                        (key) =>
                            key !== 'times-up-offline-pack' &&
                            (key.startsWith('times-up-') || key.startsWith('rss-reader-')),
                    )
                    .map((key) => caches.delete(key)),
            ),
        )
        .catch(() => {});
}

declare const __BUILD_NUMBER__: string;
const buildBadge = document.createElement('div');
buildBadge.setAttribute('aria-hidden', 'true');
buildBadge.textContent = `#${__BUILD_NUMBER__}`;
buildBadge.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:99999;font:600 14px/1.2 monospace;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;pointer-events:none;opacity:.9';
document.body.appendChild(buildBadge);
