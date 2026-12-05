import './web-components/app-shell/app-shell';
import './styles/global.css';

const root = document.getElementById('app');
if (root) {
    root.appendChild(document.createElement('lvs-app-shell'));
}

// PWA: register the service worker in production builds only — the dev
// server must stay cache-free while iterating. BASE_URL keeps the
// registration working when the app is served from a subpath.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
    });
}

declare const __BUILD_NUMBER__: string;
const buildBadge = document.createElement('div');
buildBadge.setAttribute('aria-hidden', 'true');
buildBadge.textContent = `#${__BUILD_NUMBER__}`;
buildBadge.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:99999;font:600 14px/1.2 monospace;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;pointer-events:none;opacity:.9';
document.body.appendChild(buildBadge);
