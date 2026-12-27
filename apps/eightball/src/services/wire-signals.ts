// Sloup cursor/keyword signal extraction: turns visible/dwelled canonical
// items into bounded interest signals, then ships them to eightball-api.
// Scroll-past is not an explicit endorsement; only dwell and open produce
// "more" signals, while mute produces "less". Pure helpers stay testable.
import type { WireSignal } from '../services/workbench/companion';
import { hashtagsOf, linkDomain } from './canonical/wire';
import type { CanonicalItem } from '../types';

export interface CursorSignalEvent {
    item: CanonicalItem;
    kind: 'dwell' | 'open' | 'mute';
}

const MAX_SIGNALS_PER_BATCH = 12;
const MAX_KEYWORDS_PER_ITEM = 3;
const MIN_SIGNAL_WORDS = 4;
const STOP_WORDS = new Set([
    'the',
    'and',
    'for',
    'with',
    'that',
    'this',
    'from',
    'have',
    'are',
    'was',
    'were',
    'you',
    'your',
    'they',
    'their',
    'about',
    'into',
    'just',
    'like',
    'what',
    'when',
    'how',
    'why',
    'not',
    'but',
    'its',
    'his',
    'her',
    'she',
    'him',
    'our',
    'out',
    'now',
]);

function keywordsOf(text: string): string[] {
    const words = text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((word) => word.length >= MIN_SIGNAL_WORDS && !STOP_WORDS.has(word));
    return [...new Set(words)].slice(0, MAX_KEYWORDS_PER_ITEM);
}

/** Extracts bounded, normalized interest signals from one cursor event. */
export function signalsFromEvent(event: CursorSignalEvent): WireSignal[] {
    const { item, kind } = event;
    if (kind === 'mute') {
        const author = (item.author.address || item.author.name).toLowerCase();
        return author ? [{ kind: 'author', key: author, action: 'less' }] : [];
    }
    const action = 'more';
    const signals: WireSignal[] = [];
    for (const tag of [...hashtagsOf(item)].slice(0, MAX_KEYWORDS_PER_ITEM)) {
        signals.push({ kind: 'hashtag', key: tag, action });
    }
    const domain = linkDomain(item);
    if (domain) signals.push({ kind: 'domain', key: domain, action });
    if (item.instanceHost) signals.push({ kind: 'instance', key: item.instanceHost, action });
    if (item.group?.name) signals.push({ kind: 'group', key: item.group.name.toLowerCase(), action });
    for (const word of keywordsOf(`${item.title ?? ''} ${item.bodyText ?? ''}`)) {
        signals.push({ kind: 'keyword', key: word, action });
    }
    if (kind === 'open') {
        const author = (item.author.address || item.author.name).toLowerCase();
        if (author) signals.push({ kind: 'author', key: author, action });
    }
    return signals;
}

/** Keeps the newest distinct (kind, key) signals within the batch cap. */
export function coalesceSignals(signals: WireSignal[], limit = MAX_SIGNALS_PER_BATCH): WireSignal[] {
    const byKey = new Map<string, WireSignal>();
    for (const signal of signals) {
        const key = `${signal.kind}:${signal.key}`;
        byKey.set(key, signal);
    }
    return [...byKey.values()].slice(-limit);
}
