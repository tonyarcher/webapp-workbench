/**
 * Client cache and opt-out for row-level key lines. Chrome's on-device model
 * selects the excerpts when it is available; an enabled server is the
 * fallback. This remembers them per article so a scroll past a row does not
 * re-query it.
 */

import { getArticle } from '../../db/db-query';
import { aiAvailability, runAiPrompt } from '../../packages/ai/ai';
import { isProviderEnabled } from '../../packages/ai/providers';
import type { RowHighlight } from '../../packages/core/types';
import { stripTags } from '../../packages/util/text';
import { getScopedItem, setScopedItem } from '../account-scope';
import { aiApi } from '../api';
import { KEY_LINES_SYSTEM_PROMPT, keyLinesPrompt, parseKeyLines, toRowHighlight } from '../highlights/key-lines';

const MINUTE_MS = 60_000;

const ENABLED_KEY = 'times-up:highlights-enabled';
const CACHE_TTL_MS = 60 * MINUTE_MS;

interface CacheEntry {
    at: number;
    value: RowHighlight | null;
}

const cache = new Map<string, CacheEntry>();

export function areHighlightsEnabled(): boolean {
    try {
        const raw = getScopedItem(ENABLED_KEY);
        return raw === null ? true : raw === 'true';
    } catch {
        return true;
    }
}

export function setHighlightsEnabled(enabled: boolean): void {
    try {
        setScopedItem(ENABLED_KEY, String(enabled));
    } catch {
        // storage unavailable; the session still honors the toggle
    }
    if (!enabled) cache.clear();
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('highlights-enabled-changed', { detail: { enabled } }));
    }
}

export type HighlightProvider = 'chrome' | 'server' | 'none';

/** Chrome first, then an enabled server, otherwise nothing. */
export function chooseHighlightProvider(chromeAvailable: boolean, serverEnabled: boolean): HighlightProvider {
    if (chromeAvailable) return 'chrome';
    if (serverEnabled) return 'server';
    return 'none';
}

async function chromeHighlights(articleId: string): Promise<RowHighlight | null> {
    const article = await getArticle(articleId);
    if (!article) return null;
    const body = stripTags(article.content ?? article.summary ?? '').trim();
    if (!body) return null;
    const response = await runAiPrompt(keyLinesPrompt(article.title, body), KEY_LINES_SYSTEM_PROMPT);
    return toRowHighlight(parseKeyLines(response, body));
}

/** Cached highlights, or null when disabled/unavailable/failed. */
export async function loadRowHighlights(articleId: string): Promise<RowHighlight | null> {
    if (!areHighlightsEnabled()) return null;
    const cached = cache.get(articleId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
    try {
        const chromeAvailable = isProviderEnabled('chrome') && (await aiAvailability()) === 'readily';
        const provider = chooseHighlightProvider(chromeAvailable, isProviderEnabled('server'));
        if (provider === 'none') return null;
        const value = provider === 'chrome' ? await chromeHighlights(articleId) : await aiApi.highlights(articleId);
        // Don't pin transient unavailability; successful excerpts are stable.
        if (value?.available) cache.set(articleId, { at: Date.now(), value });
        else cache.delete(articleId);
        return value;
    } catch {
        // AI is best-effort: a failed model or network call never blocks reading.
        return null;
    }
}
