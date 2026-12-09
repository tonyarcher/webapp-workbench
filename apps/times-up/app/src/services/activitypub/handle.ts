/** Pure handle parsing for ActivityPub follows: "@user@instance" and friends. */

export interface ApHandleParts {
    user: string;
    instance: string;
}

const USER_CHARS = /^[A-Za-z0-9_.-]+$/;
const MIN_LABELS = 2;
const MAX_LABEL_CHARS = 63;
const MAX_HOST_CHARS = 253;
const MIN_TLD_CHARS = 2;

function isValidUser(user: string): boolean {
    return USER_CHARS.test(user);
}

function isHostLabel(label: string): boolean {
    if (label.length < 1 || label.length > MAX_LABEL_CHARS) return false;
    if (!/^[a-z0-9]/.test(label) || !/[a-z0-9]$/.test(label)) return false;
    return /^[a-z0-9-]+$/.test(label);
}

function isValidInstance(instance: string): boolean {
    if (instance.length > MAX_HOST_CHARS) return false;
    const labels = instance.split('.');
    if (labels.length < MIN_LABELS || !labels.every(isHostLabel)) return false;
    const tld = labels[labels.length - 1] ?? '';
    return tld.length >= MIN_TLD_CHARS && [...tld].every((c) => c >= 'a' && c <= 'z');
}

/** Parse "@user@instance", "user@instance", or "acct:user@instance"; null when malformed. */
export function parseApHandleInput(raw: string): ApHandleParts | null {
    let text = raw.trim();
    if (text.startsWith('acct:')) text = text.slice('acct:'.length);
    if (text.startsWith('@')) text = text.slice(1);
    if (text.endsWith('@')) text = text.slice(0, -1);
    const at = text.indexOf('@');
    if (at <= 0 || text.indexOf('@', at + 1) >= 0) return null;
    const user = text.slice(0, at);
    const instance = text.slice(at + 1).toLowerCase();
    if (!isValidUser(user) || !isValidInstance(instance)) return null;
    const parts: ApHandleParts = { user, instance };
    return parts;
}

/** Canonical "@user@instance" form sent to the API and shown after resolve. */
export function canonicalApHandle(parts: ApHandleParts): string {
    return `@${parts.user}@${parts.instance}`;
}
