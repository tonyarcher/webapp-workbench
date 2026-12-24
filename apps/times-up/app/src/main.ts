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
import { initAccent } from './packages/core/accent';
import { applyReaderMode, loadReaderMode } from './services/reading/reader-mode';
import { currentAccountId, finishLoginFromCallback } from './services/auth';
import { parseAppConfig, setAppConfig } from './services/config';
import { setActiveAccount } from './db/db';
import { recomputeHotIfNeeded } from './db/db-query';
import { captureInstallPrompt } from './services/platform/pwa-install';
import { shouldReloadOnControllerChange, startSwUpdateChecks } from './services/platform/sw-updates';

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
initAccent();
applyReaderMode(loadReaderMode());
// A sign-out in another tab can close IndexedDB during this best-effort maintenance.
void recomputeHotIfNeeded().catch(() => {});
captureInstallPrompt();

// PWA install + offline support; registration in dev would fight HMR, so only
// the production bundle gets the service worker.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    const hadControllerAtBoot = !!navigator.serviceWorker.controller;
    const bootedAt = Date.now();
    let controllerchangeCount = 0;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        controllerchangeCount += 1;
        if (
            !shouldReloadOnControllerChange({
                hadControllerAtBoot,
                controllerchangeCount,
                refreshing,
                bootedAt,
                now: Date.now(),
            })
        ) {
            return;
        }
        refreshing = true;
        window.location.reload();
    });
    // Back/forward-cache restores can resurrect a frozen page against a
    // since-deployed build; a restored page reloads once instead of blanking.
    window.addEventListener('pageshow', (event: PageTransitionEvent) => {
        if (event.persisted) window.location.reload();
    });
    void navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}sw.js`)
        // Hash routing never navigates, so check for a new build whenever
        // the tab returns to the foreground instead.
        .then(() => startSwUpdateChecks())
        .catch(() => {});
}

declare const __BUILD_NUMBER__: string;
const buildBadge = document.createElement('div');
buildBadge.setAttribute('aria-hidden', 'true');
buildBadge.textContent = `#${__BUILD_NUMBER__}`;
buildBadge.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:99999;font:600 14px/1.2 monospace;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;pointer-events:none;opacity:.9';
document.body.appendChild(buildBadge);
