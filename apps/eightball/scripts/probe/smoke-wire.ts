// Wire dealer smoke (W1): condensation cap, adjacency, seed determinism,
// hand bounds, and the relation-chain arc. Run via `tsx scripts/smoke.ts`.

import { parseView, viewToPath } from '../../src/router';
import { fromLemmyPost, fromMastodonStatus } from '../../src/services/canonical/canonical-item';
import {
    applyInterestContext,
    contextualizePage,
    fetchAggregatedContext,
    fetchInterestContext,
    weaveInto,
} from '../../src/services/canonical/silo-context';
import { condenseItem, dealWireHand, itemsRelated, siloArticleToCanonical } from '../../src/services/canonical/wire';
import type { CanonicalItem } from '../../src/types';
import { assert, makePost } from '../smoke-helpers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const HAND_MIN = 5;
const HAND_MAX = 9;
const MAX_CONDENSED = 140;
const LEMMY_ITEM_BASE_ID = 100;
const MIN_MIX_MASTODON = 4;
const MAX_MIX_LEMMY = 3;

function lemmyItem(overrides: Parameters<typeof makePost>[0], host = 'lemmy.ml'): CanonicalItem {
    return fromLemmyPost(makePost(overrides), 'lemmy', host);
}

function mastodonItem(overrides: Record<string, unknown>): CanonicalItem {
    const status = {
        id: '1',
        content: '<p>hello</p>',
        created_at: '2026-01-01T00:00:00Z',
        account: { username: 'alice', acct: 'alice@mast.example', url: 'https://mast.example/@alice' },
        ...overrides,
    };
    return fromMastodonStatus(status as never, 'mast.example');
}

export async function runWireTests(): Promise<void> {
    // routing
    assert(parseView('/sloup').kind === 'sloup', 'sloup route parses');
    assert(parseView('/wire').kind === 'sloup', 'legacy wire route parses as sloup');
    assert(viewToPath({ kind: 'sloup' }) === '/sloup', 'sloup view path round-trips');

    // condensation: short title passthrough, long title trimmed at word boundary
    const short = lemmyItem({ name: 'Local man is fishing' });
    assert(condenseItem(short) === 'Local man is fishing', 'short title passes through');
    const LONG_TITLE_REPEATS = 40;
    const longTitle = `${'word '.repeat(LONG_TITLE_REPEATS)}end`;
    const long = lemmyItem({ name: longTitle });
    const condensed = condenseItem(long);
    assert(condensed.length <= MAX_CONDENSED, 'long title condensed to the cap');
    assert(condensed.endsWith('…'), 'condensed overflow ends with ellipsis');
    assert(!condensed.slice(0, -1).endsWith(' '), 'condensed trim lands on a word boundary');
    const mastodon = mastodonItem({ content: '<p>First sentence here. Second one follows.</p>' });
    assert(condenseItem(mastodon) === 'First sentence here.', 'mastodon condenses to the first sentence');

    // URLs never split the line at their dots
    const withUrl = mastodonItem({
        content: '<p>Read https://example.com/long/path/story today. It explains everything.</p>',
    });
    assert(
        condenseItem(withUrl) === 'Read https://example.com/long/path/story today.',
        'condense keeps URL-containing first sentence whole',
    );
    const mediaOnly = mastodonItem({
        content: '<p></p>',
        media_attachments: [{ type: 'image', url: 'https://mast.example/cat.png' }],
    });
    assert(condenseItem(mediaOnly) === 'Media post', 'media-only status still condenses to a dispatch');

    // relation-chain fixture: fishing -> expensive eating out -> cook at home
    const hook = lemmyItem({
        name: 'Local man is fishing at dawn',
        score: 900,
        creatorName: 'fisher',
        creatorActorId: 'https://lemmy.ml/u/fisher',
        communityId: 1,
        communityName: 'outdoors',
        communityTitle: 'Outdoors',
        communityActorId: 'https://lemmy.ml/c/outdoors',
        postUrl: 'https://lemmy.ml/post/1',
    });
    const counter = lemmyItem({
        name: 'Eating out is expensive now #FoodPrices',
        score: 800,
        creatorName: 'cook',
        creatorActorId: 'https://lemmy.ml/u/cook',
        communityId: 1,
        communityName: 'outdoors',
        communityTitle: 'Outdoors',
        communityActorId: 'https://lemmy.ml/c/outdoors',
        postUrl: 'https://lemmy.ml/post/2',
    });
    const reaction = mastodonItem({
        id: 'm3',
        content: '<p>@fisher@mast.example said #FoodPrices bite</p>',
        mentions: [{ acct: 'fisher@mast.example', url: 'https://mast.example/@fisher' }],
        tags: [{ name: 'FoodPrices' }],
    });
    const evidence = lemmyItem({
        name: 'Chicken at 4.20 a kilo this week',
        score: 500,
        creatorName: 'market',
        creatorActorId: 'https://lemmy.ml/u/market',
        communityId: 2,
        communityName: 'food',
        communityTitle: 'Food',
        communityActorId: 'https://lemmy.ml/c/food',
        postUrl: 'https://lemmy.ml/post/4',
        body: 'Chicken is 4.20 a kilo, down from 6. Eating out is expensive; cook instead. #FoodPrices',
    });
    const fillerA = lemmyItem({
        name: 'Weather turns cold tonight',
        score: 100,
        creatorName: 'wx',
        creatorActorId: 'https://lemmy.ml/u/wx',
        postUrl: 'https://lemmy.ml/post/5',
    });
    const fillerB = mastodonItem({
        id: 'm6',
        content: '<p>trains are late again</p>',
        account: { username: 'rail', acct: 'rail@mast.example', url: 'https://mast.example/@rail' },
    });
    const fillerC = lemmyItem({
        name: 'Go make a chicken dinner',
        score: 50,
        creatorName: 'cook',
        creatorActorId: 'https://lemmy.ml/u/cook',
        postUrl: 'https://lemmy.ml/post/7',
        body: 'Go make a chicken dinner tonight. It feeds four for the price of one takeout.',
    });
    const pool = [fillerA, evidence, fillerC, hook, reaction, fillerB, counter];

    assert(itemsRelated(hook, counter), 'same-group items are related');
    assert(itemsRelated(counter, reaction), 'hashtag-linked items are related');

    const DEAL_SEED = 42;
    const hand = dealWireHand(pool, DEAL_SEED);
    assert(hand.length >= HAND_MIN && hand.length <= HAND_MAX, 'hand size within bounds');
    assert(new Set(hand.map((item) => item.canonicalId)).size === hand.length, 'no repeats in hand');
    for (let i = 1; i < hand.length; i++) {
        const prev = hand[i - 1]!;
        const authorDeduped =
            (prev.author.address || prev.author.name) !== (hand[i]!.author.address || hand[i]!.author.name);
        assert(authorDeduped, `no adjacent same-author at position ${i}`);
    }
    assert(
        hand.every((item) => condenseItem(item).length <= MAX_CONDENSED),
        'every dispatch within cap',
    );
    assert(hand[0]?.canonicalId === hook.canonicalId, 'highest-engagement item hooks');
    const second = hand[1];
    assert(second !== undefined && itemsRelated(second, hook), 'counter relates to the hook');

    // determinism: same seed, same hand; different pool order does not matter for the hook pick
    const again = dealWireHand(pool, DEAL_SEED);
    assert(
        again.map((item) => item.canonicalId).join(',') === hand.map((item) => item.canonicalId).join(','),
        'same seed deals the same hand',
    );
    assert(dealWireHand([], 1).length === 0, 'empty pool deals empty hand');
    // Discrete source-mix proof: equal engagement, no relations, 6 Lemmy and
    // 6 Mastodon; the 65% Mastodon mix target must cap Lemmy at 3 and promote
    // Mastodon to at least 4.
    const plainLemmy = Array.from({ length: 6 }, (_, i) =>
        lemmyItem({
            id: LEMMY_ITEM_BASE_ID + i,
            name: 'Unrelated Lemmy story ' + i,
            score: 10,
            creatorName: 'lem' + i,
            creatorActorId: 'https://lemmy.ml/u/lem' + i,
            postUrl: 'https://lemmy.ml/post/100/' + i,
        }),
    );
    const plainMastodon = Array.from({ length: 6 }, (_, i) =>
        mastodonItem({
            id: 'mix' + i,
            content: '<p>Unrelated Mastodon note ' + i + '</p>',
            favourites_count: 10,
            reblogs_count: 0,
        }),
    );
    const mixHand = dealWireHand([...plainLemmy, ...plainMastodon], DEAL_SEED);
    const mixMastodon = mixHand.filter((item) => item.software === 'mastodon').length;
    const mixLemmy = mixHand.filter((item) => item.software === 'lemmy').length;
    assert(
        mixMastodon >= MIN_MIX_MASTODON && mixLemmy <= MAX_MIX_LEMMY,
        'source mix caps Lemmy and promotes Mastodon regardless of pool sizes',
    );
    assert(mixLemmy > 0 && mixMastodon > 0, 'source mix still blends both sources');

    // W2 sliders: Times Up weight moves silo items to the hook; handSize caps the hand
    const siloItem = siloArticleToCanonical({
        id: 's1',
        title: 'Senate leaders near a funding deal',
        link: 'https://example.com/story',
        domain: 'reuters.example',
        author: 'Reuters',
        summary: 'Aide warn details contested.',
        excerpt: null,
        image: null,
        canonicalUrl: 'https://example.com/story',
        sourceUrl: null,
        comments: 0,
        publishedAt: '2026-01-01T00:00:00Z',
    });
    const withSilo = [hook, counter, evidence, siloItem];
    const tuFirst = dealWireHand(withSilo, DEAL_SEED, {
        timesUp: 100,
        hotness: 0,
        recency: 0,
        storyFlow: 0,
        chaos: 0,
        handSize: 4,
    });
    assert(tuFirst[0]?.canonicalId === siloItem.canonicalId, 'Times Up slider at max hooks the silo item');
    const tuOff = dealWireHand(withSilo, DEAL_SEED, {
        timesUp: 0,
        hotness: 100,
        recency: 0,
        storyFlow: 0,
        chaos: 0,
        handSize: 4,
    });
    assert(tuOff[0]?.canonicalId === hook.canonicalId, 'Times Up slider at zero hooks the engagement leader');
    const smallHand = dealWireHand(pool, DEAL_SEED, {
        timesUp: 80,
        hotness: 60,
        recency: 50,
        storyFlow: 70,
        chaos: 30,
        handSize: 5,
    });
    assert(smallHand.length === HAND_MIN, 'handSize slider caps the hand');
    // Silo interest context (#598): mute veto, bounded affinity, lane seeds.
    const ctx = {
        interests: [
            { kind: 'hashtag', key: 'FoodPrices', label: 'Food prices', weight: 99, origin: 'import', enabled: true },
            { kind: 'hashtag', key: 'mutedtag', label: 'Muted', weight: 1, origin: 'import', enabled: false },
        ],
        mutedKeys: ['WeatherTopic'],
        sourceRefs: [
            {
                sourceKind: 'times-up-article',
                sourceId: 'tu-1',
                url: 'https://example.com/seed-story',
                title: 'Seed story from Times Up',
                publishedAt: '2026-01-01T00:00:00Z',
                score: 5,
                reason: 'lane: food',
                interestKey: 'FoodPrices',
            },
            {
                sourceKind: 'times-up-article',
                sourceId: 'tu-1',
                url: 'https://example.com/seed-story',
                title: 'Seed story duplicate',
                publishedAt: '2026-01-01T00:00:00Z',
                score: 5,
                reason: 'lane: food',
                interestKey: 'FoodPrices',
            },
        ],
    };
    const mutedByTag = lemmyItem({ name: 'Storms bring #WeatherTopic together', score: 5000 });
    const boosted = applyInterestContext([fillerA, counter, mutedByTag], ctx);
    assert(!boosted.some((item) => item.canonicalId === mutedByTag.canonicalId), 'muted hashtag vetoes item');
    assert(boosted[0]?.canonicalId === counter.canonicalId, 'bounded affinity lifts matching item first');
    const seeds = boosted.filter((item) => item.extras['siloRefId'] === 'tu-1');
    assert(seeds.length === 1, 'lane seed injected once (deduped)');
    assert(seeds[0]?.extras['reason'] === 'lane: food', 'seed reason preserved');
    const untouched = applyInterestContext([fillerA, hook], null);
    assert(untouched.length === 2, 'no context adds no seeds');

    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const okFetch = async (url: string, init?: RequestInit) => {
        seen.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
        return { ok: true, json: async () => ctx };
    };
    const fetched = await fetchInterestContext('https://silo.example/api', 'tok123', okFetch as never);
    assert(seen[0]?.url === 'https://silo.example/api/users/me/interest-context', 'interest-context URL');
    assert(seen[0]?.headers['Authorization'] === 'Bearer tok123', 'interest-context sends bearer');
    assert(seen[0]?.headers['X-Api-Version'] === '1', 'interest-context sends api version');
    assert(fetched?.mutedKeys[0] === 'WeatherTopic', 'interest-context parses muted keys');
    const anon = await fetchInterestContext('https://silo.example/api', '', okFetch as never);
    assert(anon === null, 'interest-context without token is null');
    const aggSeen: string[] = [];
    const aggFetch = async (url: string) => {
        aggSeen.push(url);
        return { ok: true, json: async () => ctx };
    };
    const agg = await fetchAggregatedContext('https://silo.example/api', aggFetch as never);
    assert(aggSeen[0] === 'https://silo.example/api/interests/aggregated', 'aggregated URL');
    assert(agg?.sourceRefs.length === 2, 'aggregated context parses source refs');
    const failingFetch = async () => ({ ok: false, json: async () => ({}) });
    assert(
        (await fetchInterestContext('https://silo.example/api', 'tok', failingFetch as never)) === null,
        'failed context fetch degrades to null',
    );
    // Page-2 items get the same mute/boost pass (no seed re-injection).
    const page2 = contextualizePage([mutedByTag, counter], ctx);
    assert(
        !page2.some((item) => item.canonicalId === mutedByTag.canonicalId),
        'contextualizePage vetoes muted on later pages',
    );
    assert(page2[0]?.canonicalId === counter.canonicalId, 'contextualizePage boosts matching page items');
    // A muted item must not be resurrected by a same-URL lane seed.
    const resurrectCtx = {
        interests: [],
        mutedKeys: ['mutedtag'],
        sourceRefs: [
            {
                sourceKind: 'times-up-article',
                sourceId: 'tu-x',
                url: 'https://example.com/muted-story',
                title: 'Muted story',
                publishedAt: '2026-01-01T00:00:00Z',
                score: 9,
                reason: 'lane: x',
                interestKey: null,
            },
        ],
    };
    const mutedStory = lemmyItem({ name: '#mutedtag muted story', postUrl: 'https://example.com/muted-story' });
    const afterCtx = applyInterestContext([mutedStory], resurrectCtx);
    assert(afterCtx.length === 0, 'muted item is not resurrected by same-URL seed');
    const STORY_HOOK_UPVOTES = 1000;
    const STORY_RELATED_UPVOTES = 100;
    const STORY_OTHER_UPVOTES = 900;
    const JIGGLE_SALT_A = 111;
    const JIGGLE_SALT_B = 222;
    const JIGGLE_COUNT = 6;
    const JIGGLE_FIRST_ID = 1;
    assert(siloItem.author.name === 'Reuters', 'silo card shows source brand');
    const airbusItem = siloArticleToCanonical({
        id: 's2',
        title: 'Airbus order news',
        link: 'https://www.airbus.com/news/1',
        domain: 'airbus.com',
        author: 'flavia.fonseca@airbus.com',
        summary: null,
        excerpt: null,
        image: null,
        canonicalUrl: 'https://www.airbus.com/news/1',
        sourceUrl: null,
        comments: 0,
        publishedAt: '2026-01-01T00:00:00Z',
    });
    assert(airbusItem.author.name === 'Airbus', 'rss author email is not shown as the fediverse handle');
    assert(airbusItem.author.address === 'airbus.com', 'silo author address is the source domain');
    // Story flow + salt jiggle: related items chain after the hook, and a
    // fresh salt reorganizes equal-engagement items deterministically.
    const storyHook = lemmyItem({
        name: 'Local man is fishing at dawn',
        score: 1000,
        upvotes: STORY_HOOK_UPVOTES,
        downvotes: 0,
        creatorName: 'fisher',
        communityId: 1,
        communityName: 'outdoors',
        communityTitle: 'Outdoors',
        communityActorId: 'https://lemmy.ml/c/outdoors',
        postUrl: 'https://lemmy.ml/post/story-hook',
    });
    const storyRelated = lemmyItem({
        name: 'Eating out is expensive now #FoodPrices',
        score: 100,
        upvotes: STORY_RELATED_UPVOTES,
        downvotes: 0,
        creatorName: 'cook',
        communityId: 1,
        communityName: 'outdoors',
        communityTitle: 'Outdoors',
        communityActorId: 'https://lemmy.ml/c/outdoors',
        postUrl: 'https://lemmy.ml/post/story-related',
    });
    const storyOther = lemmyItem({
        name: 'Weather turns cold tonight',
        score: 900,
        upvotes: STORY_OTHER_UPVOTES,
        downvotes: 0,
        creatorName: 'wx',
        communityId: 9,
        communityName: 'weather',
        communityTitle: 'Weather',
        communityActorId: 'https://lemmy.ml/c/weather',
        postUrl: 'https://lemmy.ml/post/story-other',
    });
    const story = contextualizePage([storyOther, storyRelated, storyHook], null, 0);
    assert(story[0]?.canonicalId === storyHook.canonicalId, 'story hook leads');
    assert(story[1]?.canonicalId === storyRelated.canonicalId, 'related item chains second despite lower score');
    assert(story[2]?.canonicalId === storyOther.canonicalId, 'unrelated high score follows the chain');

    const jigglePool = Array.from({ length: JIGGLE_COUNT }, (_, i) => i + JIGGLE_FIRST_ID).map((n) =>
        lemmyItem({
            name: `Equal post ${n}`,
            score: STORY_RELATED_UPVOTES,
            upvotes: STORY_RELATED_UPVOTES,
            downvotes: 0,
            creatorName: `user${n}`,
            postUrl: `https://lemmy.ml/post/jiggle-${n}`,
        }),
    );
    const saltA = contextualizePage(jigglePool, null, JIGGLE_SALT_A)
        .map((item) => item.canonicalId)
        .join(',');
    const saltAAgain = contextualizePage(jigglePool, null, JIGGLE_SALT_A)
        .map((item) => item.canonicalId)
        .join(',');
    const saltB = contextualizePage(jigglePool, null, JIGGLE_SALT_B)
        .map((item) => item.canonicalId)
        .join(',');
    assert(saltA === saltAAgain, 'same salt reorganizes identically');
    assert(saltA !== saltB, 'fresh salt reorganizes the timeline');
    // Fresh salts must visibly reorganize: with varied engagement, three
    // salts must not all produce the identical order (hook may move).
    const VARIED_TOP_SCORE = 1000;
    const VARIED_SCORE_STEP = 100;
    const VARIED_COUNT = 5;
    const variedPool = Array.from({ length: VARIED_COUNT }, (_, i) => VARIED_TOP_SCORE - i * VARIED_SCORE_STEP).map(
        (score, i) =>
            lemmyItem({
                name: `Varied ${i}`,
                upvotes: score,
                downvotes: 0,
                creatorName: `vuser${i}`,
                postUrl: `https://lemmy.ml/post/varied-${i}`,
            }),
    );
    const JIGGLE_SALT_C = 333;
    const orders = [JIGGLE_SALT_A, JIGGLE_SALT_B, JIGGLE_SALT_C].map((salt) =>
        contextualizePage(variedPool, null, salt)
            .map((item) => item.canonicalId)
            .join(','),
    );
    assert(new Set(orders).size > 1, 'different salts reorganize varied-engagement timeline');
    // Weave: inserts land every few slots, never buried past the fold.
    const woven = weaveInto(jigglePool, [storyHook, storyOther]);
    assert(woven[3]?.canonicalId === storyHook.canonicalId, 'first weave insert at slot 3');
    assert(woven[7]?.canonicalId === storyOther.canonicalId, 'second weave insert at slot 7');

    // Local mute boundary (#654): applying muted context filters locally and makes no Silo write.
    const mutedContext = { interests: [], mutedKeys: ['outdoors'], sourceRefs: [] };
    const mutedPage = applyInterestContext([hook, fillerA], mutedContext, 1);
    assert(!mutedPage.some((item) => item.canonicalId === hook.canonicalId), 'muted context vetoes matching item');
    assert(
        mutedPage.some((item) => item.canonicalId === fillerA.canonicalId),
        'non-muted item remains',
    );

    // Contract fixture (#660): pick shape has required keys and no forbidden body fields.
    const pickFixture = JSON.parse(
        readFileSync(join(process.cwd(), '..', 'silo', 'contracts', 'pick.json'), 'utf8'),
    ) as Record<string, unknown>;
    for (const key of ['id', 'feedId', 'title', 'link', 'domain', 'publishedAt', 'score', 'reasons']) {
        assert(key in pickFixture, `pick contract has ${key}`);
    }
    for (const key of ['summary', 'excerpt', 'body', 'content', 'html', 'description']) {
        assert(!(key in pickFixture), `pick contract forbids ${key}`);
    }
}
