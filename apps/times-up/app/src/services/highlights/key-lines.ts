import type { RowHighlight } from '../../packages/core/types';

/** A short list reads better than a wall of excerpts in a row. */
export const MAX_KEY_LINES = 5;
const MIN_KEY_LINE_CHARS = 12;
const MAX_KEY_LINE_CHARS = 400;
const LIST_PREFIX_RE = /^\s*(?:[-*•]|\d+[.)])\s*/;
const WRAPPING_QUOTES_RE = /^[\s"“”']+|[\s"“”']+$/g;

export const KEY_LINES_SYSTEM_PROMPT =
    'You pick the most important lines from one article. Copy exact sentences from the article text. ' +
    'Never paraphrase, never add commentary, and never invent a sentence.';

export function keyLinesPrompt(title: string, body: string, max = MAX_KEY_LINES): string {
    const header = 'Article title: ' + title + '\n\n';
    const article = 'Article:\n' + body + '\n\n';
    const instruction =
        'Return up to ' +
        max +
        ' of the most important sentences, one per line. ' +
        'Each line must be copied verbatim from the article. No bullets, no numbering, no explanation.';
    return header + article + instruction;
}

function normalize(text: string): string {
    return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function cleanLine(line: string): string {
    return line.replace(LIST_PREFIX_RE, '').replace(WRAPPING_QUOTES_RE, '').trim();
}

/**
 * Keep only lines the model copied verbatim from the body, in its order, with
 * duplicates and too-short fragments dropped. A hallucinated line is discarded
 * rather than shown as a key line.
 */
export function parseKeyLines(response: string, body: string, max = MAX_KEY_LINES): string[] {
    const haystack = normalize(body);
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const raw of response.split(/\r?\n/)) {
        const line = cleanLine(raw);
        if (line.length > MAX_KEY_LINE_CHARS) continue;
        const key = normalize(line);
        if (key.length < MIN_KEY_LINE_CHARS || seen.has(key) || !haystack.includes(key)) continue;
        seen.add(key);
        lines.push(line);
        if (lines.length >= max) break;
    }
    return lines;
}

/** Map verbatim lines onto the row-highlight shape the list already renders. */
export function toRowHighlight(lines: readonly string[]): RowHighlight | null {
    if (lines.length === 0) return null;
    return {
        available: true,
        excerpts: lines.map((text, index) => ({ index, text, score: 1 / (index + 1) })),
    };
}
