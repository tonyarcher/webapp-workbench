/** Pure input parsing for AT Protocol follows: handles, DIDs, and profile URLs. */

const MIN_LABELS = 2;
const MAX_LABEL_CHARS = 63;
const MAX_HOST_CHARS = 253;
const MIN_TLD_CHARS = 2;
const AT_PREFIX = 'at://';

function isHostLabel(label: string): boolean {
    if (label.length < 1 || label.length > MAX_LABEL_CHARS) return false;
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label);
}

function isValidHandle(handle: string): boolean {
    if (handle.length > MAX_HOST_CHARS) return false;
    const labels = handle.split('.');
    if (labels.length < MIN_LABELS || !labels.every(isHostLabel)) return false;
    const tld = labels[labels.length - 1] ?? '';
    return tld.length >= MIN_TLD_CHARS && [...tld].every((c) => c >= 'a' && c <= 'z');
}

function isValidDid(did: string): boolean {
    return (did.startsWith('did:plc:') || did.startsWith('did:web:')) && did.length > 'did:plc:'.length;
}

/**
 * Normalize free-form input to the string sent to the API: a lowercase handle
 * or a DID as-is. Returns null when the shape is not a handle, DID, or profile URL.
 */
export function parseAtprotocolInput(raw: string): string | null {
    const input = raw.trim();
    if (input === '') return null;
    if (input.startsWith(AT_PREFIX)) {
        const did = input.slice(AT_PREFIX.length);
        return isValidDid(did) ? did : null;
    }
    if (input.startsWith('did:')) return isValidDid(input) ? input : null;
    if (input.startsWith('http://') || input.startsWith('https://')) {
        const marker = 'bsky.app/profile/';
        const idx = input.indexOf(marker);
        if (idx < 0) return null;
        const rest =
            input
                .slice(idx + marker.length)
                .split('/')[0]
                ?.split('?')[0] ?? '';
        const handle = rest.toLowerCase();
        return isValidHandle(handle) ? handle : null;
    }
    const handle = input.replace(/^@/, '').toLowerCase();
    return isValidHandle(handle) ? handle : null;
}
