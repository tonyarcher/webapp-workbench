/**
 * Returns the URL only for safe schemes, null otherwise. All href/src values
 * derived from untrusted data must pass through here.
 */
export function safeUrl(url: string | null): string | null {
    if (!url) return null;
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? url : null;
    } catch {
        return null;
    }
}
