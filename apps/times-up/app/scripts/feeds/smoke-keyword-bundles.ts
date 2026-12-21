// Keyword-bundle smoke: expansion into mute rules, promotion preferences,
// and the local bundle store. Run as part of `bun scripts/smoke.ts`.
import { assert } from '../smoke-assert';
import {
    applyBundlePreferences,
    applyBundleRule,
    applyBundlesPreferences,
    bundleRuleId,
    bundleToMuteRule,
    createBundleId,
    expandBundleRules,
    loadBundles,
    removeBundleRule,
    saveBundles,
    type KeywordBundle,
} from '../../src/services/filters/keyword-bundles';
import { setScopedItem } from '../../src/services/account-scope';
import { loadKeywordPreferences, setKeywordPreference } from '../../src/services/storage/keyword-preferences';
import type { MuteRule } from '../../src/services/filters/mute-rules';

if (typeof localStorage === 'undefined') {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>)['localStorage'] = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
    };
}

const BUNDLES_KEY = 'times-up:keyword-bundles:v1';
const PREFS_KEY = 'times-up:keyword-preferences:v1';

function sample(overrides: Partial<KeywordBundle> = {}): KeywordBundle {
    return {
        id: 'bundle:smoke:1',
        name: 'Tech noise',
        scope: { kind: 'folders', folderIds: ['fold1'] },
        keywords: [
            { key: 'sponsored', volume: 'mute' },
            { key: 'ai', volume: 'more' },
        ],
        ...overrides,
    };
}

{
    localStorage.removeItem(BUNDLES_KEY);
    localStorage.removeItem(PREFS_KEY);

    const rule = bundleToMuteRule(sample());
    assert(rule !== null, 'mute keywords expand into a rule');
    assert(rule!.id === bundleRuleId('bundle:smoke:1'), 'bundle rule id is derived from the bundle id');
    assert(rule!.terms.join(',') === 'sponsored', 'only mute keywords become rule terms');
    assert(
        rule!.scope.kind === 'folders' && rule!.scope.folderIds.join(',') === 'fold1',
        'rule carries the bundle folder scope',
    );
    assert(
        bundleToMuteRule(sample({ keywords: [{ key: 'ai', volume: 'more' }] })) === null,
        'no mute keywords, no rule',
    );

    const stale: MuteRule[] = [
        {
            id: bundleRuleId('bundle:smoke:1'),
            terms: ['old'],
            match: 'title',
            mode: 'plain',
            enabled: false,
            scope: { kind: 'all' },
        },
        { id: 'handmade', terms: ['keep'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
    ];
    const expanded = applyBundleRule(stale, sample());
    assert(expanded.length === 2, 're-expansion replaces, never stacks');
    assert(expanded[0]!.id === bundleRuleId('bundle:smoke:1'), 'the bundle rule keeps its position');
    assert(expanded[1]!.id === 'handmade', 'hand-made rules survive bundle expansion');
    assert(expanded[0]!.enabled === false, 'a manual disable survives re-expansion');
    assert(expanded[0]!.terms.join(',') === 'sponsored', 'bundle terms replace stale terms');
    assert(
        bundleToMuteRule(sample({ scope: { kind: 'folders', folderIds: [] } })) === null,
        'a folder scope with no folders applies nothing',
    );
    assert(
        removeBundleRule(expanded, 'bundle:smoke:1')
            .map((r) => r.id)
            .join(',') === 'handmade',
        'removeBundleRule drops only the bundle rule',
    );

    const bundles = [sample(), sample({ id: 'bundle:smoke:2', keywords: [{ key: 'ads', volume: 'mute' }] })];
    const two = expandBundleRules([], bundles);
    assert(two.length === 2, 'expandBundleRules expands every bundle');
    assert(
        JSON.stringify(expandBundleRules(two, bundles)) === JSON.stringify(two),
        'expandBundleRules is a no-op when current',
    );

    applyBundlePreferences(sample());
    const prefs = loadKeywordPreferences();
    const prefsMap = new Map(prefs.map((item) => [item.key, item.volume]));
    assert(
        prefs.length === 2 && prefsMap.get('ai') === 'more' && prefsMap.get('sponsored') === 'mute',
        'promotion keywords become preferences and mute keywords stamp mute',
    );
    const stamped = prefs.map((item) => ({ ...item, updatedAt: 1 }));
    setScopedItem(PREFS_KEY, JSON.stringify(stamped));
    applyBundlePreferences(sample());
    assert(
        loadKeywordPreferences().every((item) => item.updatedAt === 1),
        'an unchanged preference is not rewritten',
    );

    // Cross-bundle policy: mute beats promotion, first promoter wins.
    localStorage.removeItem(PREFS_KEY);
    applyBundlesPreferences([
        sample({ id: 'bundle:smoke:3', keywords: [{ key: 'ai', volume: 'mute' }] }),
        sample({ id: 'bundle:smoke:4', keywords: [{ key: 'ai', volume: 'more' }] }),
    ]);
    const mutedAi = loadKeywordPreferences().find((item) => item.key === 'ai');
    assert(mutedAi !== undefined && mutedAi.volume === 'mute', 'a muted keyword wins over promotion');
    // A promotion saved earlier cannot outlive the mute either.
    setKeywordPreference('ai', { volume: 'more' });
    applyBundlesPreferences([sample({ id: 'bundle:smoke:7', keywords: [{ key: 'ai', volume: 'mute' }] })]);
    assert(
        loadKeywordPreferences().find((item) => item.key === 'ai')?.volume === 'mute',
        'a mute overwrites a promotion saved earlier',
    );
    localStorage.removeItem(PREFS_KEY);
    applyBundlesPreferences([
        sample({ id: 'bundle:smoke:5', keywords: [{ key: 'ai', volume: 'more' }] }),
        sample({ id: 'bundle:smoke:6', keywords: [{ key: 'ai', volume: 'less' }] }),
    ]);
    const ai = loadKeywordPreferences().find((item) => item.key === 'ai');
    assert(ai !== undefined && ai.volume === 'more', 'the first bundle to promote a key wins');

    saveBundles([sample(), { id: '', name: 'bad', scope: { kind: 'all' }, keywords: [] } as KeywordBundle]);
    const loaded = loadBundles();
    assert(loaded.length === 1 && loaded[0]!.id === 'bundle:smoke:1', 'malformed bundle rows are dropped');
    assert(typeof createBundleId() === 'string' && createBundleId() !== createBundleId(), 'bundle ids are unique');

    localStorage.removeItem(BUNDLES_KEY);
    localStorage.removeItem(PREFS_KEY);
}

console.log('smoke-keyword-bundles: ok');
