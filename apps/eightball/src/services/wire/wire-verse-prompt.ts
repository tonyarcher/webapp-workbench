// Aggressive-but-clean Sloup verse prompt built from the first loaded feeds.
import { condenseItem } from '../canonical/wire';
import type { CanonicalItem } from '../../types';

const MAX_LINES = 12;
const MAX_DISPATCHES = 10;
const MAX_LINE_CHARS = 160;

export const VERSE_SYSTEM_PROMPT = [
    'You are the house poet of Sloup, a ruthless fediverse wire.',
    'Write one short piece: a poem, rap, or quip chosen to fit the headlines.',
    'Be as aggressive as possible without sacrificing quality, accuracy, or omniscience.',
    'Punch up at power, nonsense, and absurdity; never punch down at private people.',
    'Use only the supplied dispatches. Never invent facts, names, numbers, or quotes.',
    'No hashtags, no markdown, no preamble, no explanation. 4 to 8 tight lines.',
].join(' ');

/** Builds a compact, factual dispatch block from the first loaded feed items. */
export function versePrompt(items: CanonicalItem[]): string {
    const lines = items.slice(0, MAX_DISPATCHES).map((item, index) => {
        const source = item.extras['source'] === 'times-up' ? 'Times Up' : item.software;
        return `${index + 1}. [${source}/${item.instanceHost}] ${condenseItem(item)}`;
    });
    return `First ${lines.length} dispatches on the wire:\n${lines.join('\n')}\n\nWrite the Sloup verse now.`;
}

/** Trims model output to a clean display block. */
export function cleanVerse(text: string): string {
    return text
        .replace(/\r/g, '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, MAX_LINES)
        .map((line) => line.slice(0, MAX_LINE_CHARS))
        .join('\n')
        .trim();
}
