/** Pure helpers for speed-read chunking and pacing. No DOM, no timers. */

const MS_PER_MINUTE = 60_000;
const SENTENCE_PAUSE_FACTOR = 2.0;
const CLAUSE_PAUSE_FACTOR = 1.4;
const DEFAULT_PAUSE_FACTOR = 1.0;
export function chunkWords(text: string, chunkSize: number): string[] {
    const words = text.split(/\s+/).filter(Boolean);
    const size = Math.max(1, Math.floor(chunkSize));
    const out: string[] = [];
    for (let i = 0; i < words.length; i += size) {
        out.push(words.slice(i, i + size).join(' '));
    }
    return out;
}

export function msPerChunk(wpm: number, chunkSize: number): number {
    const wordsPerMinute = Math.max(60, wpm);
    const wordsPerMs = wordsPerMinute / MS_PER_MINUTE;
    const msPerWord = 1 / wordsPerMs;
    return Math.round(msPerWord * Math.max(1, chunkSize));
}

export function pauseMultiplier(chunk: string): number {
    const last = chunk.trim().slice(-1);
    if (last === '.' || last === '!' || last === '?') return SENTENCE_PAUSE_FACTOR;
    if (last === ',' || last === ';' || last === ':') return CLAUSE_PAUSE_FACTOR;
    return DEFAULT_PAUSE_FACTOR;
}

export function nextDelay(wpm: number, chunkSize: number, chunk: string): number {
    return Math.round(msPerChunk(wpm, chunkSize) * pauseMultiplier(chunk));
}
