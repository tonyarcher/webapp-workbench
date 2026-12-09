/** Pure srcdoc builder for browser-rendered sources: no DOM, no network, no side effects. */

export const RENDER_MESSAGE_TYPE = 'timesup-render-items';
export const MAX_RENDERED_ITEMS = 50;

const BRIDGE_SELECTOR_TOKEN = '__TIMESUP_SELECTOR__';
const BRIDGE_NONCE_TOKEN = '__TIMESUP_NONCE__';
const HEAD_TAG = /<head[^>]*>/i;

/**
 * The collection snippet injected into the srcdoc frame. Plain script written
 * by us: it reads the already-rendered DOM (page scripts run in the sandbox),
 * never fetches, never touches the parent except one postMessage. The parent
 * validates everything again, so this stays small and dumb.
 */
const BRIDGE_SCRIPT = `(function () {
  var TYPE = 'timesup-render-items';
  var SELECTOR = __TIMESUP_SELECTOR__;
  var NONCE = __TIMESUP_NONCE__;
  var MAX = 50;
  var QUIET_MS = 800;
  var SUMMARY_CHARS = 300;
  function textOf(node) {
    var text = node && node.textContent ? node.textContent : '';
    return text.replace(/\\s+/g, ' ').trim();
  }
  function anchorFor(element) {
    if (element.tagName === 'A' && element.getAttribute('href')) return element;
    var inner = element.querySelector ? element.querySelector('a[href]') : null;
    if (inner) return inner;
    if (element.closest) return element.closest('a[href]');
    return null;
  }
  function collect() {
    var out = [];
    var seen = {};
    var nodes = document.querySelectorAll(SELECTOR);
    for (var i = 0; i < nodes.length && out.length < MAX; i += 1) {
      var element = nodes[i];
      var anchor = anchorFor(element);
      if (!anchor) continue;
      var href = anchor.getAttribute('href') || '';
      var resolved = href;
      try {
        resolved = new URL(href, document.baseURI).href;
      } catch (ignored) {
        continue;
      }
      if (resolved.indexOf('http://') !== 0 && resolved.indexOf('https://') !== 0) continue;
      if (seen[resolved]) continue;
      seen[resolved] = true;
      var title = textOf(anchor) || textOf(element);
      if (!title) continue;
      out.push({ title: title.slice(0, 300), link: resolved, summary: textOf(element).slice(0, SUMMARY_CHARS) });
    }
    return out;
  }
  function post() {
    try {
      parent.postMessage({ type: TYPE, nonce: NONCE, done: true, items: collect() }, '*');
    } catch (ignored) {
      /* parent gone */
    }
  }
  var timer = 0;
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(post, QUIET_MS);
  }
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule);
  if (window.MutationObserver && document.documentElement) {
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  } else {
    setTimeout(post, 3000);
  }
})();`;

/** Escape one attribute value; the page URL reaches the frame only through here. */
function escapeAttr(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** Insert markup right after <head>, or prepend when the page has no head element. */
function withHead(rawHtml: string, injection: string): string {
    if (HEAD_TAG.test(rawHtml)) return rawHtml.replace(HEAD_TAG, (match) => match + injection);
    return injection + rawHtml;
}

/** Wrap fetched page HTML as srcdoc: base URL first, then the collection bridge. */
export function buildSrcdocHtml(rawHtml: string, pageUrl: string, selector: string, nonce: string): string {
    const base = `<base href="${escapeAttr(pageUrl)}">`;
    const script = BRIDGE_SCRIPT.replace(BRIDGE_SELECTOR_TOKEN, () => JSON.stringify(selector)).replace(
        BRIDGE_NONCE_TOKEN,
        () => JSON.stringify(nonce),
    );
    const bridge = `<script>${script}</script>`;
    return withHead(rawHtml, base + bridge);
}
