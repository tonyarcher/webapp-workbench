import './web-components/app-shell/app-shell';
import './styles/global.css';
import './styles/accents.css';
import { loadSettings } from './db/settings';
import { completeMastodonCallback, syncSettingsFromCompanion } from './mutations';
import { checkForSwUpdate, startSwUpdateChecks } from './services/platform/sw-updates';
import { applyTheme, parseAppConfig, setAppConfig } from './services/workbench/config';
import {
    browserWorkbenchDeps,
    finishWorkbenchLoginFromCallback,
    saveWorkbenchError,
} from './services/workbench/workbench-auth';

type Accent = 'gold' | 'cobalt' | 'emerald' | 'violet' | 'rose';

const ACCENT_KEY = 'eightball:accent';
const VALID_ACCENTS: readonly Accent[] = ['gold', 'cobalt', 'emerald', 'violet', 'rose'];

function initAccent(): void {
    const saved = (localStorage.getItem(ACCENT_KEY) ?? '') as Accent;
    const accent = VALID_ACCENTS.includes(saved) ? saved : 'gold';
    const root = document.documentElement;
    if (accent === 'gold') {
        delete root.dataset['accent'];
    } else {
        root.dataset['accent'] = accent;
    }
    localStorage.setItem(ACCENT_KEY, accent);
}
// Runtime config (identity origin) rendered into the document at publish.
setAppConfig(parseAppConfig(document.getElementById('app-config')?.textContent));

// Theme (default OS-following, stored setting wins when present).
applyTheme((await loadSettings().catch(() => undefined))?.theme);
initAccent();

// A workbench sign-in round trip (S8) lands back here with ?code=&state=.
// Consume it before the shell mounts; failures are recorded for the account
// button to surface once, and the callback params leave the URL either way.
const workbenchDeps = browserWorkbenchDeps();
const callbackUrl = location.pathname + location.hash;
try {
    const finished = await finishWorkbenchLoginFromCallback(workbenchDeps, location.search);
    const params = new URLSearchParams(location.search);
    if (finished || params.has('code') || params.has('error')) {
        history.replaceState(null, '', callbackUrl);
    }
} catch (error) {
    saveWorkbenchError(workbenchDeps, error instanceof Error ? error.message : String(error));
    history.replaceState(null, '', callbackUrl);
}

// A Mastodon OAuth round trip lands back here via oauth-callback.html,
// which records code/state in sessionStorage and returns to this root.
// Consume it before the shell mounts so feeds load under the new session
// and a failure is already recorded when the account button first reads it.
try {
    await completeMastodonCallback();
} catch (error) {
    console.error('OAuth callback completion failed', error);
}

// Companion settings sync (S7): never blocks sign-in state; local settings
// remain authoritative whenever the companion is absent or unreachable.
await syncSettingsFromCompanion().catch((error) => console.error('settings sync failed', error));

const root = document.getElementById('app');
if (root) {
    root.appendChild(document.createElement('eb-app-shell'));
}

// PWA: register the service worker in production builds only — the dev
// server must stay cache-free while iterating. BASE_URL keeps the
// registration working when the app is served from a subpath. When a new
// service worker takes control (a fresh deploy), reload once so long-lived
// tabs pick up the new bundle instead of running the stale shell forever;
// the first-ever install has no previous controller and must not reload.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    let hadController = navigator.serviceWorker.controller !== null;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || refreshing) {
            // First-ever takeover: remember it, so a later update in this
            // same tab still reloads instead of staying stale forever.
            hadController = true;
            return;
        }
        refreshing = true;
        location.reload();
    });
    window.addEventListener('load', () => {
        void navigator.serviceWorker
            .register(`${import.meta.env.BASE_URL}sw.js`)
            // Hash routing never navigates on its own, so check for a new
            // build now and whenever the tab returns to the foreground
            // instead of leaving long-lived tabs on a stale bundle.
            .then(() => {
                startSwUpdateChecks();
                void checkForSwUpdate();
            })
            .catch(() => {});
    });
}

declare const __BUILD_NUMBER__: string;
const buildBadge = document.createElement('div');
buildBadge.setAttribute('aria-hidden', 'true');
buildBadge.textContent = `#${__BUILD_NUMBER__}`;
buildBadge.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:99999;font:600 14px/1.2 monospace;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;pointer-events:none;opacity:.9';
document.body.appendChild(buildBadge);
