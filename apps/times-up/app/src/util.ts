import type { Article } from './types';

const DAY_MS = 86_400_000;

export function formatDate(ts: number): string {
    const d = new Date(ts);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (ts >= startOfToday) {
        return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    if (ts >= startOfToday - DAY_MS) return 'Yesterday';
    if (d.getFullYear() === now.getFullYear()) {
        return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function domainOf(url: string | undefined): string {
    if (!url) return '';
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch {
        return '';
    }
}

/** Rough reading time at 265wpm, rounded up. 0 when there is nothing to read. */
const WORDS_PER_MINUTE = 265;

export function readMinutes(content?: string, summary?: string, wordCount?: number): number {
    if (wordCount && wordCount > 0) return Math.max(1, Math.ceil(wordCount / WORDS_PER_MINUTE));
    const text = stripTags(content ?? '') || summary || '';
    const words = text.split(/\s+/).filter(Boolean).length;
    if (!words) return 0;
    return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}

export function stripTags(html: string): string {
    return html.replace(/<[^>]*>/g, ' ');
}

/**
 * Build a diverse page from per-feed sorted lists: round-robin through the
 * feeds (ordered by their hottest item first) so no single source dominates
 * the page, while the top story is still the hottest overall.
 */
export function interleaveArticles(pages: Article[][], limit: number): Article[] {
    const nonEmpty = pages.filter((p) => p.length > 0);
    if (!nonEmpty.length || limit <= 0) return [];
    const head = (page: Article[] | undefined): number => page?.[0]?.hot ?? -Infinity;
    const order = [...nonEmpty.keys()].sort((a, b) => head(nonEmpty[b]) - head(nonEmpty[a]));
    const pointers = new Array(nonEmpty.length).fill(0);
    const out: Article[] = [];
    let added = true;
    while (out.length < limit && added) {
        added = takeRound(order, nonEmpty, pointers, out, limit);
    }
    return out;
}

function takeRound(order: number[], pages: Article[][], pointers: number[], out: Article[], limit: number): boolean {
    let added = false;
    for (const i of order) {
        if (out.length >= limit) break;
        const page = pages[i];
        const idx = pointers[i] ?? 0;
        if (page === undefined || idx >= page.length) continue;
        const article = page[idx];
        if (article === undefined) continue;
        out.push(article);
        pointers[i] = idx + 1;
        added = true;
    }
    return added;
}
