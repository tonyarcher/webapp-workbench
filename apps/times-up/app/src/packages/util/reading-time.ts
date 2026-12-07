import { stripTags } from './text';

/** Rough reading time at 265wpm, rounded up. 0 when there is nothing to read. */
const WORDS_PER_MINUTE = 265;

export function readMinutes(content?: string, summary?: string, wordCount?: number): number {
    if (wordCount && wordCount > 0) return Math.max(1, Math.ceil(wordCount / WORDS_PER_MINUTE));
    const text = stripTags(content ?? '') || summary || '';
    const words = text.split(/\s+/).filter(Boolean).length;
    if (!words) return 0;
    return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}
