import { getScopedItem, setScopedItem } from '../account-scope';
import { loadKeywordPreferences, setKeywordPreference, type KeywordVolume } from '../storage/keyword-preferences';
import type { MuteRule, MuteScope } from './mute-rules';

/**
 * A keyword bundle is a named selection of keywords the reader attaches to
 * folders (or globally), Feedly-style. It is a friendlier UI over two stores
 * that already exist: mute keywords expand into a server-synced mute rule,
 * promotion keywords (more/less) into local keyword preferences. The bundle
 * record itself stays local so it can be re-edited later.
 */
export type BundleVolume = 'mute' | 'less' | 'more';

export interface BundleKeyword {
    key: string;
    volume: BundleVolume;
}

export interface KeywordBundle {
    id: string;
    name: string;
    scope: MuteScope;
    keywords: BundleKeyword[];
}

const STORAGE_KEY = 'times-up:keyword-bundles:v1';
const MAX_BUNDLES = 50;
const MAX_KEYWORDS = 100;
/** Bundle-owned mute rules carry this prefix so a re-save replaces, not stacks. */
const BUNDLE_RULE_PREFIX = 'bundle-rule:';
/** Eight base-36 chars: a collision would make two bundles share one rule id. */
const ID_RANDOM_LENGTH = 10;
const ID_RADIX = 36;

export function createBundleId(): string {
    return `bundle:${Date.now()}:${Math.random().toString(ID_RADIX).slice(2, ID_RANDOM_LENGTH)}`;
}

/** The mute rule a bundle owns. Derived from the id, so re-saving replaces it. */
export function bundleRuleId(bundleId: string): string {
    return `${BUNDLE_RULE_PREFIX}${bundleId}`;
}

/** True for a rule id a bundle derives; the rule list renders these read-only. */
export function isBundleRuleId(id: string): boolean {
    return id.startsWith(BUNDLE_RULE_PREFIX);
}

function cleanKeyword(raw: unknown): BundleKeyword | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const row = raw as Record<string, unknown>;
    const key = typeof row['key'] === 'string' ? row['key'].trim().toLowerCase() : '';
    if (!key) return null;
    const volume = row['volume'];
    const clean: BundleVolume = volume === 'less' || volume === 'more' ? volume : 'mute';
    return { key, volume: clean };
}

function cleanScope(raw: unknown): MuteScope {
    if (typeof raw !== 'object' || raw === null) return { kind: 'all' };
    const row = raw as Record<string, unknown>;
    if (row['kind'] !== 'folders') return { kind: 'all' };
    const ids = Array.isArray(row['folderIds'])
        ? row['folderIds'].filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [];
    return { kind: 'folders', folderIds: [...new Set(ids)] };
}

function cleanBundle(raw: unknown): KeywordBundle | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const row = raw as Record<string, unknown>;
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    if (!id) return null;
    const keywords = Array.isArray(row['keywords'])
        ? row['keywords']
              .map(cleanKeyword)
              .filter((item): item is BundleKeyword => item !== null)
              .slice(0, MAX_KEYWORDS)
        : [];
    return {
        id,
        name: typeof row['name'] === 'string' ? row['name'] : '',
        scope: cleanScope(row['scope']),
        keywords,
    };
}

export function loadBundles(): KeywordBundle[] {
    const raw = getScopedItem(STORAGE_KEY);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map(cleanBundle)
            .filter((item): item is KeywordBundle => item !== null)
            .slice(0, MAX_BUNDLES);
    } catch {
        return [];
    }
}

export function saveBundles(bundles: KeywordBundle[]): void {
    setScopedItem(STORAGE_KEY, JSON.stringify(bundles.slice(0, MAX_BUNDLES)));
}

function cloneScope(scope: MuteScope): MuteScope {
    return scope.kind === 'folders' ? { kind: 'folders', folderIds: [...scope.folderIds] } : { kind: 'all' };
}

/**
 * The bundle's mute keywords become one mute rule; null when the bundle has
 * none, which also removes a rule a previous save created.
 */
export function bundleToMuteRule(bundle: KeywordBundle): MuteRule | null {
    const terms = bundle.keywords
        .filter((keyword) => keyword.volume === 'mute')
        .map((keyword) => keyword.key.trim().toLowerCase())
        .filter((key) => key.length > 0);
    if (terms.length === 0) return null;
    const scope = cloneScope(bundle.scope);
    // A folder scope with no folders yet applies nothing: emit no rule instead
    // of a dead one, so the editor can show the bundle as not applied yet.
    if (scope.kind === 'folders' && scope.folderIds.length === 0) return null;
    return {
        id: bundleRuleId(bundle.id),
        terms: [...new Set(terms)],
        match: 'either',
        mode: 'plain',
        enabled: true,
        scope,
    };
}

/**
 * Replace this bundle's previous rule in place (or append the new one).
 * The bundle owns terms and scope, but a manual enable/disable on the rule
 * survives re-expansion so the toggle is not reset on every mount. Keeping the
 * rule's position means an unchanged expansion compares equal and does not
 * trigger a spurious push on the next mount.
 */
export function applyBundleRule(rules: MuteRule[], bundle: KeywordBundle): MuteRule[] {
    const id = bundleRuleId(bundle.id);
    const previousIndex = rules.findIndex((rule) => rule.id === id);
    const rest = previousIndex === -1 ? rules : rules.filter((_, index) => index !== previousIndex);
    const rule = bundleToMuteRule(bundle);
    if (!rule) return rest;
    const previous = rules[previousIndex];
    if (previous) rule.enabled = previous.enabled;
    if (previousIndex === -1) return [...rest, rule];
    const next = [...rest];
    next.splice(Math.min(previousIndex, next.length), 0, rule);
    return next;
}

/** Re-expand every bundle into the rule list; the same list when unchanged. */
export function expandBundleRules(rules: MuteRule[], bundles: KeywordBundle[]): MuteRule[] {
    return bundles.reduce((acc, bundle) => applyBundleRule(acc, bundle), rules);
}

/** Drop the rule this bundle owns; hand-made rules stay untouched. */
export function removeBundleRule(rules: MuteRule[], bundleId: string): MuteRule[] {
    return rules.filter((rule) => rule.id !== bundleRuleId(bundleId));
}

/**
 * Write every bundle's promotion keywords into keyword preferences in one
 * pass, so cross-bundle conflicts resolve deterministically: a key muted by
 * any bundle wins over promotion (mute and promote must never both apply),
 * and the first bundle that promotes a key wins over later ones. A muted key
 * also stamps volume 'mute' into preferences, so a promotion saved earlier —
 * by another bundle or by hand in the interests panel — cannot outlive the
 * mute when the bundle's rule is later disabled. A keyword removed from a
 * bundle keeps its preference: the bundle records no original value to
 * restore, and the reader may have tuned it by hand.
 */
export function applyBundlesPreferences(bundles: KeywordBundle[]): void {
    const muted = new Set<string>();
    for (const bundle of bundles) {
        for (const keyword of bundle.keywords) {
            const key = keyword.key.trim().toLowerCase();
            if (keyword.volume === 'mute' && key) muted.add(key);
        }
    }
    const existing = new Map(loadKeywordPreferences().map((item) => [item.key, item]));
    // Mute wins first: overwrite any stale promotion so disabling the
    // bundle's rule later cannot resurrect it.
    for (const key of muted) {
        if (existing.get(key)?.volume === 'mute') continue;
        setKeywordPreference(key, { volume: 'mute' });
    }
    const promoted = new Set<string>();
    for (const bundle of bundles) {
        for (const keyword of bundle.keywords) {
            if (keyword.volume === 'mute') continue;
            const key = keyword.key.trim().toLowerCase();
            if (!key || muted.has(key) || promoted.has(key)) continue;
            promoted.add(key);
            const volume: KeywordVolume = keyword.volume;
            // Skip an unchanged write: rewriting would bump updatedAt and churn
            // the keyword radar's ordering on every settings visit.
            if (existing.get(key)?.volume === volume) continue;
            setKeywordPreference(key, { volume });
        }
    }
}

/** Single-bundle form of `applyBundlesPreferences`. */
export function applyBundlePreferences(bundle: KeywordBundle): void {
    applyBundlesPreferences([bundle]);
}
