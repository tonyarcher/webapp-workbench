const MULBERRY_INCREMENT = 0x6d2b79f5;
const UINT32_RANGE = 4294967296;
const FNV_PRIME = 16777619;

export function mulberry32(seed: number): () => number {
    let t = seed >>> 0;
    return () => {
        t += MULBERRY_INCREMENT;
        let r = Math.imul(t ^ (t >>> 15), 1 | t);
        r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
        return ((r ^ (r >>> 14)) >>> 0) / UINT32_RANGE;
    };
}

export function mixSeed(...parts: number[]): number {
    let hash = 2166136261;
    for (const part of parts) {
        hash ^= part >>> 0;
        hash = Math.imul(hash, FNV_PRIME);
    }
    return hash >>> 0;
}

export function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

export function pickIndex(random: () => number, length: number): number {
    if (length <= 0) return 0;
    return Math.min(length - 1, Math.floor(random() * length));
}

export function pickItem<T>(random: () => number, items: readonly T[]): T {
    const item = items[pickIndex(random, items.length)];
    if (item === undefined) throw new Error('pickItem needs a non-empty array');
    return item;
}

export function chance(random: () => number, probability: number): boolean {
    return random() < probability;
}

export function between(random: () => number, min: number, max: number): number {
    return min + Math.floor(random() * (max - min + 1));
}
