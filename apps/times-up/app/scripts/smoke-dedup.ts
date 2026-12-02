// B2 smoke: duplicate/cross-post clustering groups same-story rows by normLink.
import { assert } from './smoke-assert';
import {
    dedupArticles,
    coverageCount,
    groupIsStarred,
    groupIsUnread,
    findInGroups,
    updateGroupMember,
} from '../src/services/article-dedup';
import type { Article } from '../src/types';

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

console.log('ok: dedup clustering golden cases');
