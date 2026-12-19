// Topic starter and compact signal smoke (#663). Run via `tsx scripts/smoke.ts`.

import { parseView, viewToPath } from '../../src/router';
import {
    clearTopicSignal,
    fetchStarterTopics,
    fetchTopicSignals,
    parseStarterTopics,
    parseTopicSignals,
    saveTopicSignal,
    topicKeysOfTitle,
    topicSignalDelta,
    topicSignalsMuteItem,
} from '../../src/services/canonical/silo-topics';
import {
    applyInterestContext,
    contextualizePage,
    type SiloInterestContext,
} from '../../src/services/canonical/silo-context';
import { dealWireHand, siloArticleToCanonical } from '../../src/services/canonical/wire';
import { assert } from '../smoke-helpers';

const DEAL_SEED = 42;
const MAX_SAMPLE_TITLES = 3;
const MAX_SIGNALS = 200;
const MAX_STARTER_TOPICS = 60;
const MANY_SIGNAL_COUNT = 250;
const MANY_STARTER_COUNT = 80;

export async function runTopicTests(): Promise<void> {
    assert(parseView('/sloup').kind === 'sloup', 'sloup route parses');
    assert(parseView('/wire').kind === 'sloup', 'legacy wire route parses as sloup');
    assert(viewToPath({ kind: 'sloup' }) === '/sloup', 'sloup view path round-trips');
    assert(parseView('/topics').kind === 'topics', 'topics route parses');
    assert(parseView('/starter').kind === 'topics', 'legacy starter route parses as topics');
    assert(viewToPath({ kind: 'topics' }) === '/topics', 'topics view path round-trips');

    // #663 compact topic signals: keys match the Silo extractor, rank-time use.
    const oceanKeys = topicKeysOfTitle('Ocean warming study released');
    assert(oceanKeys.includes('phrase:ocean warming') && oceanKeys.includes('word:ocean'), 'topic keys derive');
    assert(topicKeysOfTitle(null).length === 0, 'blank title has no topic keys');
    const signals = parseTopicSignals([
        {
            topicKey: 'phrase:ocean warming',
            label: 'Ocean warming',
            volume: 'more',
            framing: 'supportive',
            handledAt: '',
            updatedAt: '',
        },
        { topicKey: 'word:ocean', label: 'Ocean', volume: 'mute', framing: 'any', handledAt: '', updatedAt: '' },
        { topicKey: '', volume: 'more', framing: 'any' },
        { topicKey: 'word:bad', volume: 'loud', framing: 'any' },
    ]);
    assert(signals.length === 2, 'invalid topic signals are dropped');
    const moreSignal = signals[0]!;
    const muteSignal = signals[1]!;
    const oceanArticle = siloArticleToCanonical({
        id: 't1',
        feedId: 'f1',
        title: 'Ocean warming study released',
        link: 'https://example.com/ocean',
        domain: 'example.com',
        publishedAt: '2026-01-01T00:00:00Z',
    });
    const neutralArticle = siloArticleToCanonical({
        id: 't2',
        feedId: 'f1',
        title: 'Budget talks continue',
        link: 'https://example.com/budget',
        domain: 'example.com',
        publishedAt: '2026-01-01T00:00:00Z',
    });
    assert(topicSignalDelta(oceanArticle, [moreSignal]) > 0, 'more topic boosts matching item');
    assert(topicSignalDelta(neutralArticle, [moreSignal]) === 0, 'unmatched topic leaves item unchanged');
    assert(topicSignalsMuteItem(oceanArticle, [muteSignal]), 'mute topic vetoes matching item');
    const framed = { ...oceanArticle, extras: { ...oceanArticle.extras, topicFraming: 'supportive' } };
    const opposed = { ...oceanArticle, extras: { ...oceanArticle.extras, topicFraming: 'opposing' } };
    assert(
        topicSignalDelta(framed, [moreSignal]) > topicSignalDelta(opposed, [moreSignal]),
        'framing preference changes delta',
    );
    const topicCtx = contextualizePage([neutralArticle, oceanArticle], null, 0, [moreSignal]);
    assert(topicCtx[0]?.extras['siloId'] === 't1', 'topic signal boosts item in page order');
    assert(
        contextualizePage([neutralArticle, oceanArticle], null, 0, [muteSignal]).every(
            (item) => item.extras['siloId'] !== 't1',
        ),
        'topic mute removes item from page order',
    );
    const dealt = dealWireHand(
        [neutralArticle, oceanArticle],
        DEAL_SEED,
        { timesUp: 0, hotness: 0, recency: 0, storyFlow: 0, chaos: 0, handSize: 2 },
        [muteSignal],
    );
    assert(dealt.length === 1 && dealt[0]?.extras['siloId'] === 't2', 'topic mute removes item from dealt hand');
    const seedContext: SiloInterestContext = {
        interests: [],
        mutedKeys: [],
        sourceRefs: [
            {
                sourceKind: 'article',
                sourceId: 'seed-1',
                url: 'https://example.com/seed',
                title: 'Ocean warming study released',
                publishedAt: null,
                score: 1,
                reason: null,
                interestKey: null,
            },
        ],
    };
    assert(
        applyInterestContext([], seedContext, 0, [muteSignal]).length === 0,
        'topic mute also filters affinity source seeds',
    );
    assert(
        topicKeysOfTitle('Ocean warming study released').join(',') === oceanKeys.join(','),
        'topic key order is deterministic',
    );
    const starter = parseStarterTopics([
        {
            topicKey: 'word:ocean',
            label: 'Ocean',
            articleCount: 3,
            sourceCount: 2,
            sampleTitles: ['a', 'b', 'c', 'd'],
            importance: 5,
        },
    ]);
    assert(starter[0]?.sampleTitles.length === MAX_SAMPLE_TITLES, 'starter parser keeps at most three titles');
    const duplicateSignals = parseTopicSignals([
        { topicKey: 'word:ocean', volume: 'more', framing: 'any' },
        { topicKey: 'word:ocean', volume: 'mute', framing: 'any' },
    ]);
    assert(duplicateSignals.length === 1 && duplicateSignals[0]?.volume === 'more', 'signal parser dedupes keys');
    const manySignals = Array.from({ length: MANY_SIGNAL_COUNT }, (_, i) => ({
        topicKey: `word:topic${i}`,
        volume: 'more',
        framing: 'any',
    }));
    assert(parseTopicSignals(manySignals).length === MAX_SIGNALS, 'signal parser caps at Silo per-user limit');
    const manyStarters = Array.from({ length: MANY_STARTER_COUNT }, (_, i) => ({
        topicKey: `word:topic${i}`,
        label: `Topic ${i}`,
        articleCount: 1,
        sourceCount: 1,
        sampleTitles: [],
        importance: 1,
    }));
    assert(
        parseStarterTopics(manyStarters).length === MAX_STARTER_TOPICS,
        'starter parser caps at Silo response limit',
    );
    const topicCalls: string[] = [];
    const topicFetch = async (url: string, init?: RequestInit) => {
        topicCalls.push(`${init?.method ?? 'GET'} ${url}`);
        return {
            ok: true,
            json: async () =>
                init?.method === 'PUT'
                    ? {
                          topicKey: 'word:ocean',
                          label: 'Ocean',
                          volume: 'more',
                          framing: 'any',
                          handledAt: '',
                          updatedAt: '',
                      }
                    : [
                          {
                              topicKey: 'word:ocean',
                              label: 'Ocean',
                              articleCount: 1,
                              sourceCount: 1,
                              sampleTitles: [],
                              importance: 1,
                          },
                      ],
        };
    };
    assert(
        (await fetchStarterTopics('https://silo.example/api', '', topicFetch as never)).length === 1,
        'public starter fetch',
    );
    assert(topicCalls[0] === 'GET https://silo.example/api/topics/starter', 'public starter URL');
    await fetchStarterTopics('https://silo.example/api', 'tok', topicFetch as never);
    assert(topicCalls[1] === 'GET https://silo.example/api/users/me/topic-starter', 'signed-in starter URL');
    assert(
        (await fetchTopicSignals('https://silo.example/api', '', topicFetch as never)).length === 0,
        'signals need token',
    );
    await fetchTopicSignals('https://silo.example/api', 'tok', topicFetch as never);
    assert(topicCalls[2] === 'GET https://silo.example/api/users/me/topic-signals', 'topic signals URL');
    const savedSignal = await saveTopicSignal(
        'https://silo.example/api',
        'tok',
        { topicKey: 'word:ocean', label: 'Ocean', volume: 'more', framing: 'any' },
        topicFetch as never,
    );
    assert(savedSignal?.volume === 'more', 'topic signal saves');
    assert(topicCalls[3] === 'PUT https://silo.example/api/users/me/topic-signals', 'topic signal save URL');
    assert(
        await clearTopicSignal('https://silo.example/api', 'tok', 'word:ocean', topicFetch as never),
        'topic signal clears',
    );
    assert(
        topicCalls[4]?.startsWith('DELETE https://silo.example/api/users/me/topic-signals?'),
        'topic signal clear URL',
    );
}
