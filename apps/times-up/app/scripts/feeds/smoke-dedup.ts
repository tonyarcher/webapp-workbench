// B2 smoke: duplicate/cross-post clustering groups same-story rows by normLink.
import { assert } from '../smoke-assert';

const priorLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
if (typeof localStorage === 'undefined') {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
        value: {
            getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
            setItem: (k: string, v: string) => void store.set(k, String(v)),
            removeItem: (k: string) => void store.delete(k),
            clear: () => void store.clear(),
        },
        configurable: true,
        writable: true,
    });
}
import {
    dedupArticles,
    coverageCount,
    dedupKey,
    groupIsStarred,
    groupIsUnread,
    findInGroups,
    loadUnmergedNormLinks,
    remergeNormLink,
    unmergeNormLink,
    updateGroupMember,
} from '../../src/services/feeds/article-dedup';
import type { Article } from '../../src/packages/core/types';

function art(overrides: Partial<Article> & { id: string; feedId: string }): Article {
    return {
        guid: overrides.id,
        title: overrides.title ?? overrides.id,
        published: overrides.published ?? 1,
        fetchedAt: 1,
        read: overrides.read ?? 0,
        starred: overrides.starred ?? false,
        popularity: overrides.popularity ?? 0,
        hot: overrides.hot ?? 0,
        ...overrides,
    } as Article;
}

// Golden: two feeds, same story => one row, covered by 2 feeds.
{
    const items = dedupArticles([
        art({ id: 'a1', feedId: 'f1', normLink: 'example.com/story', title: 'Story', hot: 10, published: 100 }),
        art({ id: 'a2', feedId: 'f2', normLink: 'example.com/story', title: 'Story copy', hot: 5, published: 90 }),
    ]);
    assert(items.length === 1, 'same normLink collapses into one row');
    assert(items[0]!.id === 'a1', 'canonical pick prefers higher hot');
    assert(coverageCount(items[0]!) === 2, 'coverage count includes canonical and duplicates');
    assert(items[0]!.duplicates?.length === 1, 'one duplicate attached');
    assert(items[0]!.duplicates?.[0]?.id === 'a2', 'duplicate member preserved');
}

// Different normLinks stay separate.
{
    const items = dedupArticles([
        art({ id: 'a1', feedId: 'f1', normLink: 'example.com/a', hot: 1 }),
        art({ id: 'a2', feedId: 'f2', normLink: 'example.com/b', hot: 1 }),
    ]);
    assert(items.length === 2, 'different normLinks do not cluster');
}

// Missing normLink never clusters.
{
    const items = dedupArticles([
        art({ id: 'a1', feedId: 'f1', normLink: undefined, title: 'Same' }),
        art({ id: 'a2', feedId: 'f2', normLink: undefined, title: 'Same' }),
    ]);
    assert(items.length === 2, 'missing normLink rows stay separate');
}

// Cluster survives marking one member read.
{
    const items = dedupArticles([
        art({ id: 'a1', feedId: 'f1', normLink: 'example.com/x', read: 1, hot: 10 }),
        art({ id: 'a2', feedId: 'f2', normLink: 'example.com/x', read: 0, hot: 5 }),
    ]);
    assert(items.length === 1, 'mixed read state still groups');
    assert(groupIsUnread(items[0]!), 'group is unread when any member unread');
    assert(items[0]!.read === 1, 'canonical keeps its own read state');
    assert(items[0]!.duplicates?.[0]?.read === 0, 'unread duplicate keeps its read state');
    const after = updateGroupMember(items, 'a2', { read: 1 });
    assert(!groupIsUnread(after[0]!), 'group becomes read when all members read');
    assert(after[0]!.read === 1, 'canonical display read flips when all members read');
}

// Per-member open: find in groups returns duplicate.
{
    const items = dedupArticles([
        art({ id: 'a1', feedId: 'f1', normLink: 'example.com/x', hot: 10 }),
        art({ id: 'a2', feedId: 'f2', normLink: 'example.com/x', hot: 5 }),
    ]);
    assert(findInGroups(items, 'a2')?.id === 'a2', 'duplicate member is findable for per-member open');
    assert(findInGroups(items, 'missing') === undefined, 'missing id returns undefined');
}

// Deterministic canonical: higher hot, then newer published, then id.
{
    const items = dedupArticles([
        art({ id: 'b', feedId: 'f2', normLink: 'example.com/x', hot: 100, published: 200 }),
        art({ id: 'a', feedId: 'f1', normLink: 'example.com/x', hot: 1, published: 300 }),
    ]);
    assert(items[0]!.id === 'b', 'higher hot wins canonical pick');
    const tie = dedupArticles([
        art({ id: 'z', feedId: 'f2', normLink: 'example.com/y', hot: 1, published: 100 }),
        art({ id: 'a', feedId: 'f1', normLink: 'example.com/y', hot: 1, published: 100 }),
    ]);
    assert(tie[0]!.id === 'a', 'id breaks ties deterministically');
}

// Idempotent: re-deduping already grouped items preserves duplicates.
{
    const once = dedupArticles([
        art({ id: 'a1', feedId: 'f1', normLink: 'example.com/x', read: 1, hot: 10 }),
        art({ id: 'a2', feedId: 'f2', normLink: 'example.com/x', read: 0, hot: 5 }),
    ]);
    const twice = dedupArticles(once);
    assert(twice.length === 1, 're-dedup keeps one row');
    assert(twice[0]!.duplicates?.length === 1, 're-dedup preserves duplicates');
    assert(groupIsUnread(twice[0]!), 're-dedup preserves unread duplicate state');
}

// Star display is derived, not polluted on canonical.
{
    const items = dedupArticles([
        art({ id: 'a1', feedId: 'f1', normLink: 'example.com/x', starred: false, hot: 10 }),
        art({ id: 'a2', feedId: 'f2', normLink: 'example.com/x', starred: true, hot: 5 }),
    ]);
    assert(groupIsStarred(items[0]!), 'group is starred when any member starred');
    assert(items[0]!.starred === false, 'canonical own starred state is not polluted');
    const after = updateGroupMember(items, 'a2', { starred: false });
    assert(!groupIsStarred(after[0]!), 'group unstars when starred member is unstarred');
}

// Unmerge: user can split a merged group back into separate rows.
{
    const input = [
        art({ id: 'a1', feedId: 'f1', normLink: 'example.com/x', hot: 10 }),
        art({ id: 'a2', feedId: 'f2', normLink: 'example.com/x', hot: 5 }),
    ];
    const merged = dedupArticles(input, new Set());
    assert(merged.length === 1, 'merged by default');
    const split = dedupArticles(input, new Set(['example.com/x']));
    assert(split.length === 2, 'unmerged normLink emits separate rows');
    assert(
        split.every((a) => !a.duplicates?.length),
        'unmerged rows have no duplicates',
    );
    unmergeNormLink('example.com/x');
    assert(loadUnmergedNormLinks().has('example.com/x'), 'unmerge persists in scoped storage');
    const splitByStorage = dedupArticles(input);
    assert(splitByStorage.length === 2, 'dedupArticles() reads unmerge storage by default');
    remergeNormLink('example.com/x');
    assert(!loadUnmergedNormLinks().has('example.com/x'), 'remerge clears persisted key');
    const mergedAgain = dedupArticles(input);
    assert(mergedAgain.length === 1, 'remerge restores merged row');
}

// Near-exact: identical normalized titles group when normLink is missing.
{
    const input = [
        art({ id: 'a1', feedId: 'f1', title: 'Breaking: Major Storm Hits Coastal City', hot: 10 }),
        art({ id: 'a2', feedId: 'f2', title: 'Breaking:  Major storm hits coastal city!', hot: 5 }),
    ];
    const items = dedupArticles(input, new Set());
    assert(items.length === 1, 'near-exact identical normalized titles group');
    assert(items[0]!.duplicates?.length === 1, 'near-exact title group keeps duplicate');
    const key = dedupKey(input[0]!);
    assert(!!key && key.startsWith('title:'), 'title-based dedup key is generated');
    const split = dedupArticles(input, new Set([key!]));
    assert(split.length === 2, 'title-based group can be unmerged by dedup key');
}

// Short/ambiguous titles do not cluster by title fallback.
{
    const items = dedupArticles(
        [art({ id: 'a1', feedId: 'f1', title: 'Update' }), art({ id: 'a2', feedId: 'f2', title: 'Update' })],
        new Set(),
    );
    assert(items.length === 2, 'short titles do not cluster');
}

console.log('ok: dedup clustering golden cases');
if (priorLocalStorage) Object.defineProperty(globalThis, 'localStorage', priorLocalStorage);
else delete (globalThis as Record<string, unknown>)['localStorage'];
