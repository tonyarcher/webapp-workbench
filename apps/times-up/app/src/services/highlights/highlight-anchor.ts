// C5 highlight anchors. A highlight stores the exact quote plus the text
// around it, so the client can re-locate the same passage after a re-render
// even when the quote words repeat in the article.

const CONTEXT_CHARS = 64;

export interface HighlightAnchor {
    quote: string;
    prefix: string;
    suffix: string;
}

export interface AnchorRange {
    start: number;
    end: number;
}

/** Capture quote + surrounding context for a selected [start, end) range. */
export function anchorFromRange(text: string, start: number, end: number): HighlightAnchor {
    return {
        quote: text.slice(start, end),
        prefix: text.slice(Math.max(0, start - CONTEXT_CHARS), start),
        suffix: text.slice(end, end + CONTEXT_CHARS),
    };
}

/**
 * Re-locate an anchor in (possibly re-rendered) text. Prefers the full
 * context match so repeated quotes resolve to the highlighted occurrence;
 * falls back to the quote alone, then null when the passage is gone.
 */
export function locateAnchor(text: string, anchor: HighlightAnchor): AnchorRange | null {
    const needle = anchor.prefix + anchor.quote + anchor.suffix;
    const at = text.indexOf(needle);
    if (at >= 0) {
        const start = at + anchor.prefix.length;
        return { start, end: start + anchor.quote.length };
    }
    const quoteAt = text.indexOf(anchor.quote);
    if (quoteAt < 0) return null;
    return { start: quoteAt, end: quoteAt + anchor.quote.length };
}
