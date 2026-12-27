// Multi-source proxy and cursor/keyword signal smoke tests.
// Run via scripts/smoke.ts.
import { coalesceSignals, signalsFromEvent } from '../../src/services/wire/wire-signals';
import {
    dedupeCanonical,
    fetchProxyPage,
    initialSourceStates,
    mergeCanonical,
} from '../../src/services/wire/wire-proxy';
import { fromLemmyPost, fromMastodonStatus } from '../../src/services/canonical/canonical-item';
import type { CanonicalItem } from '../../src/types';
import { assert, makePost } from '../smoke-helpers';

const MAX_SIGNALS = 12;

const LEMMY_SOURCE = {
    id: 'lemmy.ml',
    instance: 'lemmy.ml',
    software: 'lemmy' as const,
    auth: '',
    label: 'lemmy · lemmy.ml',
};
const MASTODON_SOURCE = {
    id: 'mast.example',
    instance: 'mast.example',
    software: 'mastodon' as const,
    auth: '',
    label: 'mastodon · mast.example',
};

function lemmyItem(overrides: Parameters<typeof makePost>[0]): CanonicalItem {
    return fromLemmyPost(makePost(overrides), 'lemmy', 'lemmy.ml');
}

function mastodonItem(overrides: Record<string, unknown>): CanonicalItem {
    const status = {
        id: 'm1',
        content: '<p>Climate talks near a deal #Climate</p>',
        created_at: '2026-01-02T00:00:00Z',
        account: { username: 'alice', acct: 'alice@mast.example', url: 'https://mast.example/@alice' },
        ...overrides,
    };
    return fromMastodonStatus(status as never, 'mast.example');
}

export async function runWireProxyTests(): Promise<void> {
    const older = lemmyItem({
        id: 1,
        name: 'First story',
        published: '2026-01-01T00:00:00Z',
        postUrl: 'https://lemmy.ml/post/1',
    });
    const newer = mastodonItem({ created_at: '2026-01-03T00:00:00Z', url: 'https://mast.example/@alice/m1' });
    const duplicate = { ...older, instanceHost: 'lemmy.world' };

    assert(dedupeCanonical([older, duplicate, newer]).length === 2, 'dedupe collapses canonical identity copies');
    const merged = mergeCanonical([older, newer, duplicate]);
    assert(merged.length === 2 && merged[0]?.canonicalId === newer.canonicalId, 'merge orders by published time');
    assert(mergeCanonical([older, duplicate]).length === 1, 'same canonical id collapses');

    const states = initialSourceStates([LEMMY_SOURCE, MASTODON_SOURCE]);
    assert(states['lemmy.ml']?.cursor === 1, 'lemmy starts at numeric page 1');
    assert(states['mast.example']?.cursor === '', 'mastodon starts at cursor empty string');

    const seen: string[] = [];
    const result = await fetchProxyPage(
        [LEMMY_SOURCE, MASTODON_SOURCE],
        states,
        { feedType: 'All', sort: 'Hot', nsfwFilter: 'Include' },
        async (source, _params, cursor) => {
            seen.push(source.id + ':' + String(cursor));
            if (source.software === 'lemmy') {
                return { items: [older], page: 1, rawCount: 1 };
            }
            return { items: [newer], page: 1, rawCount: 1, nextCursor: 'm-cursor-2' };
        },
    );
    assert(seen.sort().join(',') === 'lemmy.ml:1,mast.example:', 'each source fetches its own cursor');
    assert(
        result.items.length === 2 && result.items[0]?.canonicalId === newer.canonicalId,
        'proxy merges source pages',
    );
    assert(result.states['lemmy.ml']?.cursor === 2, 'lemmy cursor advances');
    assert(result.states['mast.example']?.cursor === 'm-cursor-2', 'mastodon cursor advances');

    const failed = await fetchProxyPage(
        [LEMMY_SOURCE, MASTODON_SOURCE],
        result.states,
        { feedType: 'All', sort: 'Hot', nsfwFilter: 'Include' },
        async (source) => {
            if (source.software === 'lemmy') throw new Error('rate limited');
            return { items: [], page: 1, rawCount: 0, nextCursor: null };
        },
    );
    assert(failed.states['lemmy.ml']?.error === 'rate limited', 'failed source records its own error');
    assert(failed.states['mast.example']?.exhausted === true, 'healthy source still completes');

    const reused = await fetchProxyPage(
        [LEMMY_SOURCE, MASTODON_SOURCE],
        failed.states,
        { feedType: 'All', sort: 'Hot', nsfwFilter: 'Include' },
        async (source) => {
            if (source.software === 'lemmy') assert(false, 'exhausted source is not refetched');
            return { items: [], page: 1, rawCount: 0, nextCursor: null };
        },
    );
    assert(reused.items.length === 0, 'exhausted sources are skipped on later pages');
    assert(
        dedupeCanonical([older, { ...older, canonicalUrl: 'https://other.example/copy' }]).length === 1,
        'canonical id dedupe wins over differing url',
    );

    // Cursor/keyword signal extraction
    const signals = signalsFromEvent({ item: newer, kind: 'dwell' });
    assert(
        signals.some((s) => s.kind === 'hashtag' && s.key === 'climate' && s.action === 'more'),
        'hashtag signal extracted',
    );
    assert(
        signals.some((s) => s.kind === 'instance' && s.key === 'mast.example'),
        'instance signal extracted',
    );
    assert(!signals.some((s) => s.key === 'a' || s.key === 'the'), 'stop words are not keywords');
    assert(signals.length <= MAX_SIGNALS, 'signal extraction stays bounded');
    const mute = signalsFromEvent({ item: newer, kind: 'mute' });
    assert(mute.length === 1 && mute[0]?.action === 'less', 'mute emits one less signal');
    const coalesced = coalesceSignals([...signals, ...signals], MAX_SIGNALS);
    assert(coalesced.length === signals.length && coalesced.length <= MAX_SIGNALS, 'coalesce deduplicates and caps');
}
