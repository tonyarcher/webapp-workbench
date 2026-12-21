import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    applyBundlePreferences,
    applyBundleRule,
    applyBundlesPreferences,
    bundleRuleId,
    bundleToMuteRule,
    createBundleId,
    expandBundleRules,
    isBundleRuleId,
    loadBundles,
    removeBundleRule,
    saveBundles,
    type KeywordBundle,
} from '../../src/services/filters/keyword-bundles';
import { setScopedItem } from '../../src/services/account-scope';
import { loadKeywordPreferences, setKeywordPreference } from '../../src/services/storage/keyword-preferences';
import type { MuteRule } from '../../src/services/filters/mute-rules';

const BUNDLES_KEY = 'times-up:keyword-bundles:v1';
const PREFS_KEY = 'times-up:keyword-preferences:v1';

function bundle(overrides: Partial<KeywordBundle> = {}): KeywordBundle {
    return {
        id: 'bundle:1:abc',
        name: 'Tech noise',
        scope: { kind: 'all' },
        keywords: [
            { key: 'sponsored', volume: 'mute' },
            { key: 'ai', volume: 'more' },
            { key: 'crypto', volume: 'less' },
        ],
        ...overrides,
    };
}

describe('keyword bundles', () => {
    beforeEach(() => {
        localStorage.removeItem(BUNDLES_KEY);
        localStorage.removeItem(PREFS_KEY);
    });

    afterEach(() => {
        localStorage.removeItem(BUNDLES_KEY);
        localStorage.removeItem(PREFS_KEY);
    });

    it('expands mute keywords into one rule with a derived id', () => {
        const rule = bundleToMuteRule(bundle());
        expect(rule).not.to.equal(null);
        expect(rule!.id).to.equal(bundleRuleId('bundle:1:abc'));
        expect(rule!.terms).to.deep.equal(['sponsored']);
        expect(rule!.match).to.equal('either');
        expect(rule!.enabled).to.equal(true);
        expect(rule!.scope).to.deep.equal({ kind: 'all' });
    });

    it('carries the bundle folder scope onto the rule as a copy', () => {
        const source = bundle({ scope: { kind: 'folders', folderIds: ['f1', 'f2'] } });
        const rule = bundleToMuteRule(source);
        expect(rule!.scope).to.deep.equal({ kind: 'folders', folderIds: ['f1', 'f2'] });
        // The rule owns its copy; mutating it must not reach the bundle it came from.
        if (rule!.scope.kind === 'folders') rule!.scope.folderIds.push('f3');
        expect(source.scope).to.deep.equal({ kind: 'folders', folderIds: ['f1', 'f2'] });
        saveBundles([source]);
        expect(loadBundles()[0]!.scope).to.deep.equal({ kind: 'folders', folderIds: ['f1', 'f2'] });
    });

    it('produces no rule when the bundle has no mute keywords', () => {
        expect(bundleToMuteRule(bundle({ keywords: [{ key: 'ai', volume: 'more' }] }))).to.equal(null);
        expect(bundleToMuteRule(bundle({ keywords: [{ key: '  ', volume: 'mute' }] }))).to.equal(null);
    });

    it('replaces the bundle previous rule and keeps other rules', () => {
        const existing: MuteRule[] = [
            { id: 'other', terms: ['old'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
            {
                id: bundleRuleId('bundle:1:abc'),
                terms: ['stale'],
                match: 'title',
                mode: 'plain',
                enabled: true,
                scope: { kind: 'all' },
            },
        ];
        const next = applyBundleRule(existing, bundle());
        expect(next.map((r) => r.id)).to.deep.equal(['other', bundleRuleId('bundle:1:abc')]);
        expect(next[1]!.terms).to.deep.equal(['sponsored']);
        expect(next[0]!.terms).to.deep.equal(['old']);
    });

    it('drops the bundle rule when no mute keywords remain', () => {
        const existing: MuteRule[] = [
            {
                id: bundleRuleId('bundle:1:abc'),
                terms: ['stale'],
                match: 'title',
                mode: 'plain',
                enabled: true,
                scope: { kind: 'all' },
            },
        ];
        const next = applyBundleRule(existing, bundle({ keywords: [{ key: 'ai', volume: 'more' }] }));
        expect(next).to.deep.equal([]);
    });

    it('removeBundleRule deletes only that bundle rule', () => {
        const existing: MuteRule[] = [
            {
                id: bundleRuleId('bundle:1:abc'),
                terms: ['x'],
                match: 'title',
                mode: 'plain',
                enabled: true,
                scope: { kind: 'all' },
            },
            { id: 'handmade', terms: ['y'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
        ];
        const next = removeBundleRule(existing, 'bundle:1:abc');
        expect(next.map((r) => r.id)).to.deep.equal(['handmade']);
    });

    it('writes promotion keywords and mutes as preferences', () => {
        applyBundlePreferences(bundle());
        const prefs = loadKeywordPreferences();
        // A muted keyword stamps volume 'mute' so no stale promotion can
        // outlive it; promotions write their own volume.
        expect(prefs.map((p) => `${p.key}:${p.volume}`).sort()).to.deep.equal([
            'ai:more',
            'crypto:less',
            'sponsored:mute',
        ]);
    });

    it('saves and reloads bundles, dropping malformed rows', () => {
        saveBundles([
            bundle(),
            { id: '', name: 'no id', scope: { kind: 'all' }, keywords: [] } as KeywordBundle,
            {
                id: 'bundle:2:x',
                name: 'ok',
                scope: { kind: 'all' },
                keywords: [{ key: 'ok', volume: 'bogus' }],
            } as unknown as KeywordBundle,
        ]);
        const loaded = loadBundles();
        expect(loaded.map((b) => b.id)).to.deep.equal(['bundle:1:abc', 'bundle:2:x']);
        // Bad volume falls back to mute rather than poisoning preferences.
        expect(loaded[1]!.keywords[0]!.volume).to.equal('mute');
    });

    it('keeps a manual disable when re-expanding the bundle rule', () => {
        const disabled: MuteRule = {
            id: bundleRuleId('bundle:1:abc'),
            terms: ['sponsored'],
            match: 'either',
            mode: 'plain',
            enabled: false,
            scope: { kind: 'all' },
        };
        const next = applyBundleRule([disabled], bundle());
        expect(next).to.have.length(1);
        expect(next[0]!.enabled).to.equal(false);
        expect(next[0]!.terms).to.deep.equal(['sponsored']);
    });

    it('expandBundleRules expands every bundle and is a no-op when current', () => {
        const second = bundle({ id: 'bundle:2:def', name: 'Other', keywords: [{ key: 'ads', volume: 'mute' }] });
        const expanded = expandBundleRules([], [bundle(), second]);
        expect(expanded.map((r) => r.id)).to.deep.equal([bundleRuleId('bundle:1:abc'), bundleRuleId('bundle:2:def')]);
        expect(expandBundleRules(expanded, [bundle(), second])).to.deep.equal(expanded);
    });

    it('skips preference writes when the volume is already set', () => {
        applyBundlePreferences(bundle());
        const stamped = loadKeywordPreferences().map((item) => ({ ...item, updatedAt: 1 }));
        setScopedItem(PREFS_KEY, JSON.stringify(stamped));
        applyBundlePreferences(bundle());
        expect(loadKeywordPreferences().every((item) => item.updatedAt === 1)).to.equal(true);
        // A real volume change still writes.
        applyBundlePreferences(bundle({ keywords: [{ key: 'ai', volume: 'less' }] }));
        const ai = loadKeywordPreferences().find((item) => item.key === 'ai');
        expect(ai!.volume).to.equal('less');
        expect(ai!.updatedAt).not.to.equal(1);
    });

    it('createBundleId is unique per call', () => {
        expect(createBundleId()).not.to.equal(createBundleId());
    });

    it('isBundleRuleId recognises only bundle-derived ids', () => {
        expect(isBundleRuleId(bundleRuleId('bundle:1:abc'))).to.equal(true);
        expect(isBundleRuleId('handmade')).to.equal(false);
        expect(isBundleRuleId('bundle-rule:')).to.equal(true);
    });

    it('keeps the bundle rule at its position when re-expanding', () => {
        const middle: MuteRule[] = [
            { id: 'first', terms: ['a'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
            {
                id: bundleRuleId('bundle:1:abc'),
                terms: ['stale'],
                match: 'title',
                mode: 'plain',
                enabled: true,
                scope: { kind: 'all' },
            },
            { id: 'last', terms: ['b'], match: 'title', mode: 'plain', enabled: true, scope: { kind: 'all' } },
        ];
        const next = applyBundleRule(middle, bundle());
        // An unchanged position keeps the JSON stable, so a mount re-expansion
        // does not push a reorder the reader never asked for.
        expect(next.map((rule) => rule.id)).to.deep.equal(['first', bundleRuleId('bundle:1:abc'), 'last']);
        expect(next[1]!.terms).to.deep.equal(['sponsored']);
    });

    it('produces no rule for a folder scope with no folders yet', () => {
        const pending = bundle({ scope: { kind: 'folders', folderIds: [] } });
        expect(bundleToMuteRule(pending)).to.equal(null);
        // A rule from an earlier save is dropped, not left dead in the list.
        const existing: MuteRule[] = [
            {
                id: bundleRuleId('bundle:1:abc'),
                terms: ['stale'],
                match: 'title',
                mode: 'plain',
                enabled: true,
                scope: { kind: 'folders', folderIds: ['f1'] },
            },
        ];
        expect(applyBundleRule(existing, pending)).to.deep.equal([]);
    });

    it('muted keywords win over promotions across bundles', () => {
        const muter = bundle({ id: 'bundle:3:m', keywords: [{ key: 'ai', volume: 'mute' }] });
        const promoter = bundle({ id: 'bundle:3:p', keywords: [{ key: 'ai', volume: 'more' }] });
        applyBundlesPreferences([muter, promoter]);
        const muted = loadKeywordPreferences().find((item) => item.key === 'ai');
        expect(muted?.volume).to.equal('mute');
        // The reverse order applies the same rule: mute still wins.
        applyBundlesPreferences([promoter, muter]);
        expect(loadKeywordPreferences().find((item) => item.key === 'ai')?.volume).to.equal('mute');
    });

    it('a mute overwrites a promotion saved earlier', () => {
        // A promotion from an earlier save (or a hand-tuned interests value)
        // must not outlive the mute, or disabling the bundle's rule would
        // resurrect it.
        setKeywordPreference('ai', { volume: 'more' });
        applyBundlesPreferences([bundle({ id: 'bundle:3:w', keywords: [{ key: 'ai', volume: 'mute' }] })]);
        expect(loadKeywordPreferences().find((item) => item.key === 'ai')?.volume).to.equal('mute');
    });

    it('the first bundle that promotes a key wins', () => {
        const first = bundle({ id: 'bundle:4:a', keywords: [{ key: 'ai', volume: 'more' }] });
        const second = bundle({ id: 'bundle:4:b', keywords: [{ key: 'ai', volume: 'less' }] });
        applyBundlesPreferences([first, second]);
        const ai = loadKeywordPreferences().find((item) => item.key === 'ai');
        expect(ai?.volume).to.equal('more');
    });
});
