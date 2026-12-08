/** URL and HTML safety defaults for the client platform. */
export interface LinkSafety {
    safeUrl(url: string | undefined | null): string | undefined;
    domain(url: string | undefined): string;
    strip(html: string): string;
    sanitize(html: string): string;
}

export function safeHttpUrl(url: string | undefined | null): string | undefined {
    if (!url) return undefined;
    try {
        const u = new URL(url.trim());
        return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
    } catch {
        return undefined;
    }
}

export function domainOf(url: string | undefined): string {
    if (!url) return '';
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch {
        return '';
    }
}
