// Pure-TypeScript SHA-256 (FIPS 180-4). Fallback for plain-HTTP origins,
// which have no WebCrypto (`crypto.subtle`). Same S256, no new dependency.

const WORD_BITS = 32;
const WORD_BYTES = 4;
const BLOCK_BYTES = 64;
const BLOCK_BITS_SHIFT = 6;
const LENGTH_FIELD_BYTES = 8;
const PADDING_MARKER = 0x80;
const BYTE_LENGTH_HIGH_DIVISOR = 0x20000000;
const BYTE_TO_BIT_SHIFT = 3;
const INITIAL_SCHEDULE_WORDS = 16;
const TOTAL_SCHEDULE_WORDS = 64;
const MESSAGE_SCHEDULE_S0_BACK = 15;
const MESSAGE_SCHEDULE_S0_ROT_1 = 7;
const MESSAGE_SCHEDULE_S0_ROT_2 = 18;
const MESSAGE_SCHEDULE_S0_SHIFT = 3;
const MESSAGE_SCHEDULE_S1_BACK = 2;
const MESSAGE_SCHEDULE_S1_ROT_1 = 17;
const MESSAGE_SCHEDULE_S1_ROT_2 = 19;
const MESSAGE_SCHEDULE_S1_SHIFT = 10;
const MESSAGE_SCHEDULE_RECURRENCE_BACK_LONG = 16;
const MESSAGE_SCHEDULE_RECURRENCE_BACK_SHORT = 7;
const BIG_SIGMA0_ROT_1 = 2;
const BIG_SIGMA0_ROT_2 = 13;
const BIG_SIGMA0_ROT_3 = 22;
const BIG_SIGMA1_ROT_1 = 6;
const BIG_SIGMA1_ROT_2 = 11;
const BIG_SIGMA1_ROT_3 = 25;
const STATE_A = 0;
const STATE_B = 1;
const STATE_C = 2;
const STATE_D = 3;
const STATE_E = 4;
const STATE_F = 5;
const STATE_G = 6;
const STATE_H = 7;
const STATE_WORDS = 8;
const TOTAL_ROUNDS = 64;
const DIGEST_BYTES = 32;

const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
    0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
    0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
    0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
    0xc67178f2,
];

const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

function rotr(x: number, n: number): number {
    return ((x >>> n) | (x << (WORD_BITS - n))) >>> 0;
}

// All schedule/state indexes are provably in range; the fallback keeps
// consumers with noUncheckedIndexedAccess happy without `!` assertions.
function at(words: Uint32Array | number[], i: number): number {
    return words[i] ?? 0;
}

function paddedMessage(data: Uint8Array): DataView {
    const paddedLen = (((data.length + LENGTH_FIELD_BYTES) >> BLOCK_BITS_SHIFT) + 1) << BLOCK_BITS_SHIFT;
    const msg = new Uint8Array(paddedLen);
    msg.set(data);
    msg[data.length] = PADDING_MARKER;
    const view = new DataView(msg.buffer);
    view.setUint32(paddedLen - LENGTH_FIELD_BYTES, Math.floor(data.length / BYTE_LENGTH_HIGH_DIVISOR));
    view.setUint32(paddedLen - WORD_BYTES, (data.length << BYTE_TO_BIT_SHIFT) >>> 0);
    return view;
}

function expandSchedule(view: DataView, off: number, w: Uint32Array): void {
    for (let i = 0; i < INITIAL_SCHEDULE_WORDS; i++) w[i] = view.getUint32(off + i * WORD_BYTES);
    for (let i = INITIAL_SCHEDULE_WORDS; i < TOTAL_SCHEDULE_WORDS; i++) {
        const s0 =
            (rotr(at(w, i - MESSAGE_SCHEDULE_S0_BACK), MESSAGE_SCHEDULE_S0_ROT_1) ^
                rotr(at(w, i - MESSAGE_SCHEDULE_S0_BACK), MESSAGE_SCHEDULE_S0_ROT_2) ^
                (at(w, i - MESSAGE_SCHEDULE_S0_BACK) >>> MESSAGE_SCHEDULE_S0_SHIFT)) >>>
            0;
        const s1 =
            (rotr(at(w, i - MESSAGE_SCHEDULE_S1_BACK), MESSAGE_SCHEDULE_S1_ROT_1) ^
                rotr(at(w, i - MESSAGE_SCHEDULE_S1_BACK), MESSAGE_SCHEDULE_S1_ROT_2) ^
                (at(w, i - MESSAGE_SCHEDULE_S1_BACK) >>> MESSAGE_SCHEDULE_S1_SHIFT)) >>>
            0;
        w[i] =
            (at(w, i - MESSAGE_SCHEDULE_RECURRENCE_BACK_LONG) +
                s0 +
                at(w, i - MESSAGE_SCHEDULE_RECURRENCE_BACK_SHORT) +
                s1) >>>
            0;
    }
}

function roundStep(v: Uint32Array, wi: number, ki: number): void {
    const s1 =
        (rotr(at(v, STATE_E), BIG_SIGMA1_ROT_1) ^
            rotr(at(v, STATE_E), BIG_SIGMA1_ROT_2) ^
            rotr(at(v, STATE_E), BIG_SIGMA1_ROT_3)) >>>
        0;
    const ch = ((at(v, STATE_E) & at(v, STATE_F)) ^ (~at(v, STATE_E) & at(v, STATE_G))) >>> 0;
    const t1 = (at(v, STATE_H) + s1 + ch + ki + wi) >>> 0;
    const s0 =
        (rotr(at(v, STATE_A), BIG_SIGMA0_ROT_1) ^
            rotr(at(v, STATE_A), BIG_SIGMA0_ROT_2) ^
            rotr(at(v, STATE_A), BIG_SIGMA0_ROT_3)) >>>
        0;
    const maj =
        ((at(v, STATE_A) & at(v, STATE_B)) ^ (at(v, STATE_A) & at(v, STATE_C)) ^ (at(v, STATE_B) & at(v, STATE_C))) >>>
        0;
    const t2 = (s0 + maj) >>> 0;
    v[STATE_H] = at(v, STATE_G);
    v[STATE_G] = at(v, STATE_F);
    v[STATE_F] = at(v, STATE_E);
    v[STATE_E] = (at(v, STATE_D) + t1) >>> 0;
    v[STATE_D] = at(v, STATE_C);
    v[STATE_C] = at(v, STATE_B);
    v[STATE_B] = at(v, STATE_A);
    v[STATE_A] = (t1 + t2) >>> 0;
}

function compressBlock(h: Uint32Array, w: Uint32Array): void {
    const v = Uint32Array.from(h);
    for (let i = 0; i < TOTAL_ROUNDS; i++) roundStep(v, at(w, i), at(K, i));
    for (let i = 0; i < STATE_WORDS; i++) h[i] = (at(h, i) + at(v, i)) >>> 0;
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
    const h = Uint32Array.from(H0);
    const w = new Uint32Array(TOTAL_SCHEDULE_WORDS);
    const view = paddedMessage(data);
    for (let off = 0; off < view.byteLength; off += BLOCK_BYTES) {
        expandSchedule(view, off, w);
        compressBlock(h, w);
    }
    const out = new Uint8Array(DIGEST_BYTES);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < STATE_WORDS; i++) outView.setUint32(i * WORD_BYTES, at(h, i));
    return out;
}
