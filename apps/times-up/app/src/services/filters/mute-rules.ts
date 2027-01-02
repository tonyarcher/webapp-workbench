import type { Article } from '../../packages/core/types';
import { getScopedItem, setScopedItem } from '../account-scope';
import { scheduleSettingsPush } from '../alerts/settings-push';

const BASE36_RADIX = 36;
const RANDOM_ID_END_INDEX = 8;
const MAX_HIDDEN_TITLES = 5;

export type MuteMatch = 'title' | 'body' | 'either' | 'author' | 'domain';
export type MuteMode = 'plain' | 'pattern';
export type MuteScope = { kind: 'all' } | { kind: 'folders'; folderIds: string[] };

export interface MuteRule {
    id: string;
    /** Words or phrases to match; any non-empty term can mute. */
    terms: string[];
    match: MuteMatch;
    mode: MuteMode;
    enabled: boolean;
    scope: MuteScope;
}

export type FeedFolderLookup = ReadonlyMap<string, readonly string[]> | Record<string, readonly string[]>;

export const MUTE_RULES_KEY = 'times-up:mute-rules';

let muteUndoSnapshot: MuteRule[] | null = null;

/** Remember the previous rules so the last mute change can be undone once. */
export function rememberMuteUndo(rules: readonly MuteRule[]): void {
    muteUndoSnapshot = rules.map((r) => ({
        ...r,
        terms: [...r.terms],
        scope: r.scope.kind === 'folders' ? { kind: 'folders', folderIds: [...r.scope.folderIds] } : { kind: 'all' },
    }));
}

export function peekMuteUndo(): MuteRule[] | null {
    return muteUndoSnapshot;
}

export function consumeMuteUndo(): MuteRule[] | null {
    const snap = muteUndoSnapshot;
    muteUndoSnapshot = null;
    return snap;
}

export function clearMuteUndo(): void {
    muteUndoSnapshot = null;
}

function isMuteMatch(value: unknown): value is MuteMatch {
    return value === 'title' || value === 'body' || value === 'either' || value === 'author' || value === 'domain';
}

function isMuteMode(value: unknown): value is MuteMode {
    return value === 'plain' || value === 'pattern';
}

function normalizeTerms(terms: unknown): string[] {
    if (!Array.isArray(terms)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const t of terms) {
        if (typeof t !== 'string') continue;
        const clean = t.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(clean);
    }
    return out;
}

function normalizeScope(scope: unknown): MuteScope {
    if (typeof scope !== 'object' || scope === null) return { kind: 'all' };
    const row = scope as Record<string, unknown>;
    if (row['kind'] === 'folders') {
        const folderIds = Array.isArray(row['folderIds'])
            ? Array.from(
                  new Set(
                      row['folderIds'].filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
                  ),
              )
            : [];
        return { kind: 'folders', folderIds };
    }
    return { kind: 'all' };
}

/** Normalize untrusted stored or synced mute rule data. */
export function parseMuteRules(parsed: unknown): MuteRule[] {
    if (!Array.isArray(parsed)) return [];
    const out: MuteRule[] = [];
    for (const item of parsed) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as Record<string, unknown>;
        const id = typeof row['id'] === 'string' ? row['id'] : '';
        const terms = normalizeTerms(row['terms']);
        const match = isMuteMatch(row['match']) ? row['match'] : 'either';
        const mode = isMuteMode(row['mode']) ? row['mode'] : 'plain';
        const enabled = row['enabled'] !== false;
        const scope = normalizeScope(row['scope']);
        if (!id || terms.length === 0) continue;
        out.push({ id, terms, match, mode, enabled, scope });
    }
    return out;
}

export function loadMuteRules(): MuteRule[] {
    try {
        const raw = getScopedItem(MUTE_RULES_KEY);
        if (!raw) return [];
        return parseMuteRules(JSON.parse(raw) as unknown);
    } catch {
        return [];
    }
}

export function saveMuteRules(rules: MuteRule[]): void {
    try {
        setScopedItem(MUTE_RULES_KEY, JSON.stringify(rules));
    } catch {
        // storage unavailable; rules just won't persist
    }
    scheduleSettingsPush();
}

export function createMuteRuleId(): string {
    return `mute:${Date.now()}:${Math.random().toString(BASE36_RADIX).slice(2, RANDOM_ID_END_INDEX)}`;
}

function folderIdsForFeed(feedId: string, lookup: FeedFolderLookup | undefined): readonly string[] {
    if (!lookup) return [];
    if (lookup instanceof Map) return lookup.get(feedId) ?? [];
    return (lookup as Record<string, readonly string[]>)[feedId] ?? [];
}

function ruleAppliesToArticle(rule: MuteRule, article: Article, lookup: FeedFolderLookup | undefined): boolean {
    if (rule.scope.kind === 'all') return true;
    const feedFolders = folderIdsForFeed(article.feedId, lookup);
    return rule.scope.folderIds.some((id) => feedFolders.includes(id));
}

function domainFromArticle(article: Article): string {
    const raw = article.link || '';
    try {
        return new URL(raw).hostname.toLowerCase();
    } catch {
        return raw.toLowerCase();
    }
}

function matchesGlob(haystack: string, pattern: string): boolean {
    let regex = '^.*';
    for (const ch of pattern) {
        if (ch === '*') regex += '.*';
        else if (ch === '?') regex += '.';
        else regex += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    regex += '.*$';
    try {
        return new RegExp(regex, 'is').test(haystack);
    } catch {
        return false;
    }
}

function termMatches(term: string, haystack: string, mode: MuteMode): boolean {
    const needle = term.toLowerCase().trim();
    if (!needle) return false;
    return mode === 'pattern' ? matchesGlob(haystack, needle) : haystack.includes(needle);
}

/** True when any enabled in-scope rule matches the article (any term match mutes). */
export function isMutedArticle(article: Article, rules: MuteRule[], lookup?: FeedFolderLookup): boolean {
    if (rules.length === 0) return false;
    const enabled = rules.filter((r) => r.enabled && r.terms.length > 0 && ruleAppliesToArticle(r, article, lookup));
    if (enabled.length === 0) return false;
    const title = (article.title ?? '').toLowerCase();
    const body = `${article.summary ?? ''} ${article.content ?? ''}`.toLowerCase();
    const either = `${title} ${body}`;
    const author = (article.author ?? '').toLowerCase();
    const domain = domainFromArticle(article);
    for (const rule of enabled) {
        const haystack =
            rule.match === 'title'
                ? title
                : rule.match === 'body'
                  ? body
                  : rule.match === 'author'
                    ? author
                    : rule.match === 'domain'
                      ? domain
                      : either;
        for (const term of rule.terms) {
            if (termMatches(term, haystack, rule.mode ?? 'plain')) return true;
        }
    }
    return false;
}

export function filterMutedArticles<T extends Article>(
    articles: T[],
    rules: MuteRule[],
    lookup?: FeedFolderLookup,
): T[] {
    if (articles.length === 0 || rules.length === 0) return articles;
    if (!rules.some((r) => r.enabled && r.terms.length > 0)) return articles;
    return articles.filter((a) => !isMutedArticle(a, rules, lookup));
}

/** Parse user-entered terms from comma/newline-separated text. */
export function parseMuteTerms(input: string): string[] {
    return normalizeTerms(input.split(/[\n,]+/));
}

export function muteScopeLabel(scope: MuteScope, folderTitleById?: ReadonlyMap<string, string>): string {
    if (scope.kind === 'all') return 'All folders';
    const names = scope.folderIds.map((id) => folderTitleById?.get(id) ?? id);
    if (names.length <= 2) return names.join(', ');
    return `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}

export interface MutePreview {
    total: number;
    hidden: number;
    samples: string[];
}

/** Preview how many articles a draft rule would hide, without persisting it. */
export function previewMutedArticles(
    articles: readonly Article[],
    rule: MuteRule,
    lookup?: FeedFolderLookup,
): MutePreview {
    const hiddenTitles: string[] = [];
    let hidden = 0;
    for (const article of articles) {
        if (!isMutedArticle(article, [rule], lookup)) continue;
        hidden++;
        if (hiddenTitles.length < MAX_HIDDEN_TITLES) hiddenTitles.push(article.title || '(untitled)');
    }
    return { total: articles.length, hidden, samples: hiddenTitles };
}

export function restoreMuteUndo(): boolean {
    const snap = consumeMuteUndo();
    if (!snap) return false;
    saveMuteRules(snap);
    return true;
}
