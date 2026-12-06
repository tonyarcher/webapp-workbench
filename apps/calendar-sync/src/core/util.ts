const ASCII_MAX = 0x7f;
const TWO_BYTE_MAX = 0x7ff;
const THREE_BYTE_MAX = 0xffff;
const THREE_BYTES = 3;
const FOUR_BYTES = 4;
const FNV1A_PRIME = 0x01000193;
const HEX_RADIX = 16;
const FNV1A64_PRIME = 0x100000001b3n;
const UINT64_MASK = 0xffffffffffffffffn;
const HASH_HEX_LENGTH = 16;
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asString(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}

export function asNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function asArray(value: unknown): unknown[] | undefined {
    return Array.isArray(value) ? value : undefined;
}

/** Join a base URL and a path without doubling or dropping slashes. `./` stays `./`. */
export function joinUrl(base: string, path: string): string {
    const trimmedPath = path.replace(/^\/+/, '');
    if (base === './' || base === '.') return `./${trimmedPath}`;
    const trimmedBase = base.replace(/\/+$/, '');
    return `${trimmedBase}/${trimmedPath}`;
}

export function utf8ByteLength(text: string): number {
    let n = 0;
    for (const ch of text) {
        const code = ch.codePointAt(0) ?? 0;
        if (code <= ASCII_MAX) n += 1;
        else if (code <= TWO_BYTE_MAX) n += 2;
        else if (code <= THREE_BYTE_MAX) n += THREE_BYTES;
        else n += FOUR_BYTES;
    }
    return n;
}

export function fnv1a(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, FNV1A_PRIME);
    }
    return (hash >>> 0).toString(HEX_RADIX);
}

/** 64-bit FNV-1a, used for stable IDs where a 32-bit hash is too collision-prone. */
export function fnv1a64(text: string): string {
    let hash = 0xcbf29ce484222325n;
    for (let i = 0; i < text.length; i++) {
        hash ^= BigInt(text.charCodeAt(i));
        hash = (hash * FNV1A64_PRIME) & UINT64_MASK;
    }
    return hash.toString(HEX_RADIX).padStart(HASH_HEX_LENGTH, '0');
}

export function pad2(n: number): string {
    return String(n).padStart(2, '0');
}

export function utcYmd(ms: number): string {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function startOfUtcDay(ms: number): number {
    const d = new Date(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
