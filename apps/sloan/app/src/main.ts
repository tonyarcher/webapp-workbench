import { finishLoginFromCallback } from './lib/api/auth';
import { parseAppConfig, setAppConfig } from './lib/api/config';
import './components/shell/index';
import './styles.css';
import { initTheme } from './lib/theme/theme';

setAppConfig(parseAppConfig(document.getElementById('app-config')?.textContent ?? ''));
initTheme();

async function boot(): Promise<void> {
    const loggedIn = await finishLoginFromCallback().catch((err: unknown) => {
        try {
            sessionStorage.setItem('sl.auth.error', err instanceof Error ? err.message : 'Sign-in failed');
        } catch {
            // ignore storage failures; the sign-in card still renders
        }
        return false;
    });
    if (loggedIn) window.dispatchEvent(new CustomEvent('sl-auth-changed'));
    const root = document.getElementById('root');
    if (!root) throw new Error('Missing #root element');
    root.innerHTML = '<sl-app-shell></sl-app-shell>';
}

void boot();

declare const __BUILD_NUMBER__: string;
const buildBadge = document.createElement('div');
buildBadge.setAttribute('aria-hidden', 'true');
buildBadge.textContent = `#${__BUILD_NUMBER__}`;
buildBadge.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:99999;font:600 14px/1.2 monospace;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;pointer-events:none;opacity:.9';
document.body.appendChild(buildBadge);
