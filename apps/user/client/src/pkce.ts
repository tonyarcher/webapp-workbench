import { sha256Bytes } from './sha256.ts';

const UNRESERVED = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

// Largest byte value that maps fairly onto UNRESERVED: 256 = 3 * 66 + 58,
// so indexing with (byte % 66) would favor the first 58 characters. Bytes
// at or above this bound are drawn again instead of being folded in.
const BYTE_COUNT = 256;
const MAX_UNBIASED_BYTE = Math.floor(BYTE_COUNT / UNRESERVED.length) * UNRESERVED.length;

export function randomVerifier(length = 64): string {
    const chars: string[] = [];
    const batch = new Uint8Array(length);
    while (chars.length < length) {
        crypto.getRandomValues(batch);
        for (const b of batch) {
            if (b >= MAX_UNBIASED_BYTE) continue;
            chars.push(UNRESERVED.charAt(b % UNRESERVED.length));
            if (chars.length === length) break;
        }
    }
    return chars.join('');
}

export async function challengeS256(verifier: string): Promise<string> {
    const data = new TextEncoder().encode(verifier);
    // Plain-HTTP origins (LAN hosts) have no WebCrypto; same S256 either way.
    const subtle = globalThis.crypto?.subtle;
    const hash = subtle ? new Uint8Array(await subtle.digest('SHA-256', data)) : sha256Bytes(data);
    return bytesToB64url(hash);
}

export function authorizeUrl(params: {
    authorizeEndpoint: string;
    clientId: string;
    redirectUri: string;
    challenge: string;
    state: string;
}): string {
    const q = new URLSearchParams({
        response_type: 'code',
        client_id: params.clientId,
        redirect_uri: params.redirectUri,
        code_challenge: params.challenge,
        code_challenge_method: 'S256',
        state: params.state,
    });
    const sep = params.authorizeEndpoint.includes('?') ? '&' : '?';
    return `${params.authorizeEndpoint}${sep}${q.toString()}`;
}

function bytesToB64url(bytes: Uint8Array): string {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
