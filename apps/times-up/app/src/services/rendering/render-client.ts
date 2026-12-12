/**
 * Browser-rendered source extraction, self-contained and removable as a unit.
 *
 * Deleting this folder plus three touchpoints restores today's behavior
 * (browser feeds fall back to the server scrape fetch): the one guarded call
 * in services/syncing/foreground-sync.ts, the one checkbox in the scrape
 * settings UI, and the /sources/raw-html plus /feeds/{id}/client-items
 * endpoints (which then go uncalled).
 */
import { sourcesApi } from '../api/feeds/api-sources';
import { buildSrcdocHtml, MAX_RENDERED_ITEMS, RENDER_MESSAGE_TYPE } from './render-bridge';

export const RENDER_CLIENT_ENABLED = true;
export const RENDER_TIMEOUT_MS = 15_000;

const MAX_TITLE_CHARS = 300;
const MAX_LINK_CHARS = 2000;
const MAX_SUMMARY_CHARS = 1000;

/** The subscribed-feed fields rendering needs; the library payload carries the rest. */
export interface BrowserFeed {
    id: string;
    pageUrl?: string | undefined;
    itemSelector?: string | undefined;
}

export interface RenderedItem {
    title: string;
    link: string;
    summary?: string | undefined;
}

export interface RenderResult {
    saved: number;
}

/** True when the payload has the bridge shape, before item-level checks. */
function isRenderMessage(data: unknown): data is { items: unknown[] } {
    if (typeof data !== 'object' || data === null) return false;
    const record = data as Record<string, unknown>;
    if (record['type'] !== RENDER_MESSAGE_TYPE) return false;
    return Array.isArray(record['items']);
}

/** Resolve against the page; only http(s) survives, capped by length. */
function resolveHttpLink(raw: string, pageUrl: string): string | null {
    let resolved: string;
    try {
        resolved = new URL(raw, pageUrl).href;
    } catch {
        return null;
    }
    if (resolved.length > MAX_LINK_CHARS) return null;
    if (!resolved.startsWith('http://') && !resolved.startsWith('https://')) return null;
    return resolved;
}

/** One bridge entry to a submittable item; null drops it. */
function sanitizeEntry(entry: unknown, pageUrl: string): RenderedItem | null {
    if (typeof entry !== 'object' || entry === null) return null;
    const record = entry as Record<string, unknown>;
    const title = typeof record['title'] === 'string' ? record['title'].trim() : '';
    if (title === '' || typeof record['link'] !== 'string') return null;
    const link = resolveHttpLink(record['link'], pageUrl);
    if (link === null) return null;
    const summary = typeof record['summary'] === 'string' ? record['summary'].slice(0, MAX_SUMMARY_CHARS) : '';
    const clean: RenderedItem = { title: title.slice(0, MAX_TITLE_CHARS), link };
    if (summary !== '') clean.summary = summary;
    return clean;
}

/** Validate a bridge payload: shape, per-item caps, http(s) links, deduped, capped. */
export function sanitizeRenderedItems(data: unknown, pageUrl: string): RenderedItem[] {
    if (!isRenderMessage(data)) return [];
    const seen = new Set<string>();
    const items: RenderedItem[] = [];
    for (const entry of data.items) {
        const item = sanitizeEntry(entry, pageUrl);
        if (item === null || seen.has(item.link)) continue;
        seen.add(item.link);
        items.push(item);
        if (items.length >= MAX_RENDERED_ITEMS) break;
    }
    return items;
}

/** The page URL and selector a browser feed must carry to render. */
function requiresTarget(feed: BrowserFeed): { pageUrl: string; selector: string } {
    if (!feed.pageUrl || !feed.itemSelector) throw new Error('Browser feed needs a page URL and an item selector');
    return { pageUrl: feed.pageUrl, selector: feed.itemSelector };
}

let tail: Promise<RenderResult> | null = null;

const NONCE_RADIX = 36;

/** Per-render nonce the bridge echoes; page scripts posting the same message type without it are ignored. */
function newNonce(): string {
    const cryptoObj = globalThis.crypto;
    if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
    return `${Date.now().toString(NONCE_RADIX)}-${Math.random().toString(NONCE_RADIX).slice(2)}`;
}

/**
 * Render one browser feed through a sandboxed srcdoc frame and submit what it
 * finds. Calls chain onto one tail, so concurrent triggers serialize instead
 * of opening parallel frames.
 */
export function renderBrowserFeed(feed: BrowserFeed, signal?: AbortSignal): Promise<RenderResult> {
    const previous = tail ?? Promise.resolve({ saved: 0 });
    const run = previous.then(() => renderNow(feed, signal));
    tail = run.then(
        (result) => result,
        () => ({ saved: 0 }),
    );
    return run;
}

/** Fetch raw HTML, collect it in the frame, and submit the sanitized items. */
async function renderNow(feed: BrowserFeed, signal?: AbortSignal): Promise<RenderResult> {
    const target = requiresTarget(feed);
    const raw = await sourcesApi.rawHtml(target.pageUrl);
    const nonce = newNonce();
    const srcdoc = buildSrcdocHtml(raw.html, raw.finalUrl, target.selector, nonce);
    const items = await collectFromFrame(srcdoc, raw.finalUrl, nonce, signal);
    const submitted = await sourcesApi.submitClientItems(feed.id, items);
    return { saved: submitted.saved };
}

/** Hidden sandbox frame (scripts only, never same-origin) that posts its list back. */
function spawnFrame(srcdoc: string): HTMLIFrameElement {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.display = 'none';
    frame.srcdoc = srcdoc;
    document.body.appendChild(frame);
    return frame;
}

/** First nonce-matching bridge post wins; timeout and abort always tear down. */
function collectFromFrame(
    srcdoc: string,
    pageUrl: string,
    nonce: string,
    signal?: AbortSignal,
): Promise<RenderedItem[]> {
    if (typeof document === 'undefined') return Promise.reject(new Error('Browser rendering needs a document'));
    if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return new Promise<RenderedItem[]>((resolve, reject) => {
        const frame = spawnFrame(srcdoc);
        const done = (): void => {
            window.clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            window.removeEventListener('message', onMessage);
            frame.remove();
        };
        const timer = window.setTimeout(() => {
            done();
            reject(new Error('Browser render timed out'));
        }, RENDER_TIMEOUT_MS);
        const onAbort = (): void => {
            done();
            reject(new DOMException('Aborted', 'AbortError'));
        };
        const onMessage = (event: MessageEvent): void => {
            if (event.source !== frame.contentWindow || !isRenderMessage(event.data)) return;
            const record = event.data as Record<string, unknown>;
            // Only the bridge knows this render's nonce. Page scripts can spoof the
            // message type, but their posts carry no matching nonce and are ignored;
            // a matching empty post is a legitimate no-items result and resolves.
            if (record['nonce'] !== nonce) return;
            done();
            resolve(sanitizeRenderedItems(event.data, pageUrl));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        window.addEventListener('message', onMessage);
    });
}
