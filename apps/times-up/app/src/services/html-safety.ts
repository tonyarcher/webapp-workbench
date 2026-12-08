import { domainOf, safeHttpUrl, type LinkSafety } from './url';

const NAMED_HTML_ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
};

function decodeHtmlEntities(text: string): string {
    return text.replace(/&(#(?:x[0-9a-fA-F]+|\d+)|[A-Za-z][A-Za-z0-9]*);/g, (whole, body: string) => {
        const code =
            body.startsWith('#x') || body.startsWith('#X')
                ? Number.parseInt(body.slice(2), 16)
                : body.startsWith('#')
                  ? Number.parseInt(body.slice(1), 10)
                  : Number.NaN;
        if (Number.isFinite(code)) {
            try {
                return String.fromCodePoint(code);
            } catch {
                return whole;
            }
        }
        return NAMED_HTML_ENTITIES[body] ?? whole;
    });
}

export function stripHtml(html: string | undefined): string {
    if (!html) return '';
    const text = decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '));
    return text.replace(/\s+/g, ' ').trim();
}

const SAFE_TAGS = new Set([
    'p',
    'div',
    'span',
    'br',
    'hr',
    'a',
    'img',
    'ul',
    'ol',
    'li',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'blockquote',
    'pre',
    'code',
    'em',
    'strong',
    'b',
    'i',
    'u',
    's',
    'small',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'td',
    'th',
    'caption',
    'figure',
    'figcaption',
]);

const ATTR_ALLOWLIST: Record<string, Set<string>> = {
    a: new Set(['href', 'title']),
    img: new Set(['src', 'srcset', 'alt', 'title', 'width', 'height']),
    td: new Set(['colspan', 'rowspan']),
    th: new Set(['colspan', 'rowspan']),
};

// Tags that get removed wholesale (content included) rather than unwrapped.
const DROP_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'svg', 'math']);

function safeUrlValue(value: string): string | null {
    const trimmed = value.trim();
    if (trimmed.startsWith('//')) {
        return safeHttpUrl(`https:${trimmed}`) ?? null;
    }
    return safeHttpUrl(trimmed) ?? null;
}

function safeSrcset(value: string): string | null {
    const out: string[] = [];
    for (const candidate of value.split(',')) {
        const parts = candidate.trim().split(/\s+/);
        const url = parts[0];
        if (!url) return null;
        const safe = safeUrlValue(url);
        if (!safe) return null;
        out.push([safe, ...parts.slice(1)].join(' '));
    }
    return out.length ? out.join(', ') : null;
}

function handleAllowedAttr(node: Element, name: string, value: string): void {
    if (name === 'href' || name === 'src') {
        const safe = safeUrlValue(value);
        if (safe) node.setAttribute(name, safe);
        else node.removeAttribute(name);
        return;
    }
    if (name === 'srcset') {
        const safe = safeSrcset(value);
        if (safe) node.setAttribute(name, safe);
        else node.removeAttribute(name);
    }
}

function sanitizeNodeAttrs(node: Element, tag: string): void {
    const allowed = ATTR_ALLOWLIST[tag] ?? new Set<string>();
    for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase();
        if (!allowed.has(name)) {
            node.removeAttribute(attr.name);
            continue;
        }
        handleAllowedAttr(node, name, attr.value);
    }
}

function unwrapNode(node: Element): void {
    const parent = node.parentNode;
    if (!parent) return;
    while (node.firstChild) parent.insertBefore(node.firstChild, node);
    parent.removeChild(node);
}

function sanitizeRoot(root: Element): void {
    for (const node of Array.from(root.getElementsByTagName('*'))) {
        const tag = node.tagName.toLowerCase();
        if (DROP_TAGS.has(tag)) {
            node.parentNode?.removeChild(node);
            continue;
        }
        sanitizeNodeAttrs(node, tag);
        if (!SAFE_TAGS.has(tag)) unwrapNode(node);
    }
}

export function sanitizeHtml(html: string | undefined): string {
    if (!html) return '';
    let doc: Document;
    try {
        doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    } catch {
        return stripHtml(html);
    }
    const root = (doc as Document & { body?: HTMLElement }).body ?? doc.documentElement;
    sanitizeRoot(root);
    const body = (doc as Document & { body?: HTMLElement }).body;
    const serialized = body ? body.innerHTML : new XMLSerializer().serializeToString(root);
    return serialized.replace(/^<div[^>]*>/, '').replace(/<\/div>\s*$/, '');
}

/** Default LinkSafety for the client platform. */
export const linkSafety: LinkSafety = {
    safeUrl: (url) => safeHttpUrl(url),
    domain: (url) => domainOf(url),
    strip: (html) => stripHtml(html),
    sanitize: (html) => sanitizeHtml(html),
};
