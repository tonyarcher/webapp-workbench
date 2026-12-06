import { safeHttpUrl } from './url';

const DENSITY_SCALE = 1000;
const HASH_MULTIPLIER = 31;
const HUE_DEGREES = 360;
const SECONDARY_HUE_OFFSET = 42;

export function firstImageUrl(html: string | undefined, base?: string): string | undefined {
    if (!html) return undefined;
    const patterns: RegExp[] = [
        /<img[^>]+(?:data-srcset|data-original-src|data-lazy-src|data-original|data-src|data-url|data-image|data-thumb)=["']([^"']+)["']/i,
        /<img[^>]+src=["']([^"']+)["']/i,
        /<img[^>]+srcset=["']([^"']+)["']/i,
        /<source[^>]+srcset=["']([^"']+)["']/i,
        /<video[^>]+poster=["']([^"']+)["']/i,
    ];
    for (const re of patterns) {
        const m = re.exec(html);
        if (!m) continue;
        const raw = m[1]?.trim();
        if (!raw) continue;
        const isSrcset = re.source.includes('srcset');
        let candidate: string | undefined;
        if (isSrcset) {
            let best = 0;
            let bestUrl: string | undefined;
            for (const part of raw.split(',')) {
                const tokens = part.trim().split(/\s+/);
                const url = tokens[0];
                if (!url) continue;
                const desc = tokens[1] ?? '';
                const w = /^(\d+)w$/i.exec(desc)?.[1];
                const x = /^(\d+(?:\.\d+)?)x$/i.exec(desc)?.[1];
                const score = w ? Number(w) : x ? Math.round(Number(x) * DENSITY_SCALE) : 0;
                if (score >= best) {
                    best = score;
                    bestUrl = url;
                }
            }
            candidate = bestUrl ?? raw.split(',')[0]?.trim().split(/\s+/)[0];
        } else {
            candidate = raw;
        }
        if (!candidate) continue;
        const resolved = resolveUrl(candidate, base);
        const safe = safeHttpUrl(resolved);
        if (safe) return safe;
    }
    return undefined;
}

/**
 * Suggest a higher-resolution sibling for a thumbnail URL. Always keep the
 * original as a fallback: a sized filename may be the only one the server has,
 * and a signed query must be left byte-for-byte intact or its signature breaks.
 * Only WordPress-style -WIDTHxHEIGHT path markers are changed; query and
 * fragment are never touched.
 */
export function upgradeImageUrl(url: string): string | undefined {
    try {
        const u = new URL(url);
        const match = /^(.*)-\d{2,4}x\d{2,4}(\.[a-z0-9]+)$/i.exec(u.pathname);
        if (!match) return undefined;
        u.pathname = `${match[1]}${match[2]}`;
        return u.toString();
    } catch {
        return undefined;
    }
}

/**
 * Ordered candidates for a thumbnail, sharpest first. The feed URL is always
 * last: a guessed sibling can 404 or be a placeholder, so the URL the feed
 * actually served remains the final fallback. Query strings and fragments are
 * preserved because signed CDN URLs break when they are rewritten.
 */
export function imageCandidates(url: string): string[] {
    const out: string[] = [];
    const add = (candidate: string | undefined): void => {
        if (candidate && !out.includes(candidate)) out.push(candidate);
    };
    try {
        const u = new URL(url);
        if (/^i\.ytimg\.com$/i.test(u.hostname)) {
            const id = /^\/vi\/([A-Za-z0-9_-]+)\/(?:hqdefault|mqdefault|sddefault|0)\.jpg$/i.exec(u.pathname)?.[1];
            if (id) {
                add(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`);
                add(`https://i.ytimg.com/vi/${id}/sddefault.jpg`);
            }
        }
    } catch {
        // Not an absolute URL; keep only what the caller supplied.
    }
    add(upgradeImageUrl(url));
    add(url);
    return out;
}

function resolveUrl(url: string, base?: string): string | undefined {
    const trimmed = url.trim();
    if (!trimmed) return undefined;
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (!base) return undefined;
    try {
        return new URL(trimmed, base).href;
    } catch {
        return undefined;
    }
}

export function faviconUrl(url: string | undefined): string | undefined {
    if (!url) return undefined;
    try {
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
        return `${u.origin}/favicon.ico`;
    } catch {
        return undefined;
    }
}

export function cardPlaceholderStyle(article: { id: string; title: string }): string {
    let h = 0;
    const seed = article.id || article.title;
    for (let i = 0; i < seed.length; i++) h = (h * HASH_MULTIPLIER + seed.charCodeAt(i)) >>> 0;
    const hue = h % HUE_DEGREES;
    const hue2 = (hue + SECONDARY_HUE_OFFSET) % HUE_DEGREES;
    return `background: linear-gradient(135deg, hsl(${hue}, 32%, 86%), hsl(${hue2}, 38%, 74%));`;
}

/** A feed icon or favicon is not a usable card cover; ask the source page instead. */
export function isFallbackImageUrl(url: string | undefined): boolean {
    if (!url) return true;
    // Any favicon or site icon, regardless of extension or host (e.g. a
    // WordPress site icon served as favicon.png?fit=32,32), is too small to
    // be a card cover.
    if (/favicon/i.test(url)) return true;
    if (/site[-_]?icon/i.test(url)) return true;
    // WordPress and similar serve 32x32 site icons with the size in the query
    // string rather than the path (fit=32,32 / w=32&h=32).
    if (/[?#][^#]*\b32\b/i.test(url) && /[?#][^#]*(?:fit|w|h|width|height|size)\b/i.test(url)) {
        return true;
    }
    if (/\b32x32\b/i.test(url) || /\b32%2c32\b/i.test(url)) return true;
    if (/[\/_-](?:16|32|48|64)x(?:16|32|48|64)(?:[\/._?&#]|$)/i.test(url)) return true;
    return /favicon\.ico|[/-]32x32[/.]/i.test(url);
}

export function articleImage(
    article: { content?: string | undefined; link?: string | undefined } & { image?: string | undefined },
    feedIcon?: string,
): string | undefined {
    const fromContent = firstImageUrl(article.content, article.link);
    if (fromContent) return fromContent;
    const fromImage = safeHttpUrl((article as { image?: string }).image);
    if (fromImage) return fromImage;
    if (feedIcon) {
        const safe = safeHttpUrl(feedIcon);
        if (safe) return safe;
    }
    return faviconUrl(article.link);
}
