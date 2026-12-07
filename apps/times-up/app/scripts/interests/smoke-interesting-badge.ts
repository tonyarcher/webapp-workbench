// Interesting badge counts: unread-only ranking, never read rows.
// Split from smoke-interesting.ts to keep both files under the 500-line ceiling.
import { assert } from '../smoke-assert';
import * as f from './smoke-interesting-fixtures';

// ---- the badge counts interesting unread, never read rows ----
{
    const { computeCount } = await import('../../src/services/interests/interesting-counts-refresh');
    const { setInterestingHideRead } = await import('../../src/services/interests/interesting-counts');
    const { saveWordMap, saveInterestingStrictness } = await import(
        '../../src/services/interests/interesting-settings'
    );

    const shims = globalThis as Record<string, unknown>;
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    saveWordMap({ rust: 4, guide: 1 });
    saveInterestingStrictness('f1', 0);
    const article = (i: number, read: 0 | 1) => ({
        id: `a${i}`,
        feedId: 'feed1',
        guid: `a${i}`,
        title: `Rust Guide ${i}`,
        published: i,
        fetchedAt: 0,
        read,
        starred: false,
        popularity: 1,
        hot: 0,
    });
    const batch = Array.from({ length: 40 }, (_, i) => article(i, 0));
    assert(
        computeCount('f1', batch, {}) === f.RANKED_BATCH_SIZE,
        'the Interesting badge counts the whole ranked batch, not the page',
    );
    const mixed = batch.map((a, i) => ({ ...a, read: (i < 10 ? 1 : 0) as 0 | 1 }));
    assert(computeCount('f1', mixed, {}) === f.MIXED_BATCH_SIZE, 'read rows never inflate the Interesting badge');
    setInterestingHideRead('f1', true);
    assert(
        computeCount('f1', mixed, {}) === f.MIXED_BADGE_COUNT,
        'the transient hide-read switch no longer changes the badge',
    );
    setInterestingHideRead('f1', false);
}
