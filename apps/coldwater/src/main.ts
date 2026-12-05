import './web-components/app-shell/app-shell';
import './styles/global.css';

/** Mount the shell when the document has its root element. */
export function mountApp(root: HTMLElement | null): void {
    if (!root) return;
    root.appendChild(document.createElement('cw-app-shell'));
}

mountApp(document.getElementById('app'));

declare const __BUILD_NUMBER__: string;
const buildBadge = document.createElement('div');
buildBadge.setAttribute('aria-hidden', 'true');
buildBadge.textContent = `#${__BUILD_NUMBER__}`;
buildBadge.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:99999;font:600 14px/1.2 monospace;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;pointer-events:none;opacity:.9';
document.body.appendChild(buildBadge);
