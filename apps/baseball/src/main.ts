import { html, render } from 'lit';
import './widgets/index';
import './index.css';
import './local-game/local-game.css';
import './local-game/shell/app-shell';
import './register-sw';

const root = document.getElementById('root');
if (root) {
    render(html`<baseball-app></baseball-app>`, root);
}

declare const __BUILD_NUMBER__: string;
const buildBadge = document.createElement('div');
buildBadge.setAttribute('aria-hidden', 'true');
buildBadge.textContent = `#${__BUILD_NUMBER__}`;
buildBadge.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:99999;font:600 14px/1.2 monospace;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;pointer-events:none;opacity:.9';
document.body.appendChild(buildBadge);
