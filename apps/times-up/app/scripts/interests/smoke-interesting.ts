// Interesting-filter smoke: word maps, settings persistence, scoring, decision state, router.
import { assert } from '../smoke-assert';
import * as f from './smoke-interesting-fixtures';

// ---- Interesting view: starred-word map, settings, ranking, decision state, router ----
{
    const {
        buildWordMap,
        extractWords,
        interestingScore,
        mergeStarredWordMap,
        rankInteresting,
        titleHasLearnedWord,
        topWords,
        toDecisionState,
    } = await import('../../src/services/interests/interesting-words');
    const {
        adjustWordMap,
        adjustWordWeight,
        isHideReadFolder,
        loadInterestingShadow,
        loadWordMap,
        loadWordMapIds,
        saveInterestingShadow,
        saveWordMap,
    } = await import('../../src/services/interests/interesting-settings');

    assert(
        extractWords('The Quick, Brown Fox!').join(',') === 'quick,brown,fox',
        'extractWords lowercases and drops stopwords',
    );
    assert(extractWords('Go to Mars').join(',') === 'mars', 'extractWords drops short tokens and stopwords');
    assert(extractWords('the and of').length === 0, 'extractWords empties glue-only titles');

    const starredTitles = [{ title: 'Kubernetes Rust Performance' }];
    const readTitles = [{ title: 'Kubernetes News Roundup' }];
    const wordMap = buildWordMap(starredTitles, readTitles);
    assert(wordMap['kubernetes'] === f.K8S_STAR_READ_WEIGHT, 'buildWordMap adds star weight 4 and read weight 1');
    assert(wordMap['rust'] === f.STAR_ONLY_WORD_WEIGHT, 'buildWordMap star-only word weighs 4');
    assert(wordMap['news'] === 1, 'buildWordMap read-only word weighs 1');

    assert(
        interestingScore({ title: 'Rust Kubernetes' }, wordMap) === f.RUST_KUBERNETES_SCORE,
        'interestingScore averages weights over tokens',
    );
    assert(interestingScore({ title: 'Unrelated Zebra' }, wordMap) === 0, 'interestingScore is 0 for unknown words');
    assert(interestingScore({ title: 'the!' }, wordMap) === 0, 'interestingScore is 0 for empty token lists');

    const top = topWords({ b: 2, a: 2, c: 1 }, 2);
    assert(top.map((w) => w.word).join(',') === 'a,b', 'topWords breaks ties alphabetically');
    assert(topWords({ a: 1 }, 0).length === 0, 'topWords with n=0 returns empty');

    const shims = globalThis as Record<string, unknown>;
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    saveInterestingShadow({ f1: true });
    assert(loadInterestingShadow()['f1'] === true, 'interesting shadow settings round-trip');
    mem.set('times-up:interesting-shadow', 'oops');
    assert(Object.keys(loadInterestingShadow()).length === 0, 'interesting shadow falls back to {} on invalid JSON');
    mem.set('times-up:interesting-shadow', JSON.stringify({ f1: 'yes', f2: 1 }));
    assert(Object.keys(loadInterestingShadow()).length === 0, 'interesting shadow keeps true-valued string keys only');

    saveWordMap({ rust: 4 });
    assert(loadWordMap()['rust'] === f.WORD_MAP_TRIP_WEIGHT, 'word map settings round-trip');
    adjustWordMap('Rust Performance', f.STAR_WEIGHT_STEP);
    assert(loadWordMap()['rust'] === f.CACHED_WORD_STAR_WEIGHT, 'adjustWordMap adds star weight to cached words');
    adjustWordMap('Rust Performance', -f.DOUBLE_STAR_WEIGHT_STEP);
    assert(loadWordMap()['rust'] === undefined, 'adjustWordMap clamps to zero and removes the entry');
    mem.set('times-up:word-map', JSON.stringify({ rust: 'lots' }));
    assert(loadWordMap()['rust'] === undefined, 'word map drops non-numeric entries');
    saveWordMap({});
    mem.delete('times-up:word-map-ids');
    adjustWordMap('Rust Performance', f.STAR_WEIGHT_STEP, 'a1');
    adjustWordMap('Rust Performance', f.STAR_WEIGHT_STEP, 'a1');
    assert(loadWordMap()['rust'] === f.RUST_WORD_COUNT, 'adjustWordMap counts one article once');
    adjustWordMap('Rust Performance', -f.STAR_WEIGHT_STEP, 'a1');
    assert(loadWordMap()['rust'] === undefined, 'adjustWordMap unstar forgets the id');
    adjustWordMap('Rust Performance', f.STAR_WEIGHT_STEP, 'a1');
    assert(loadWordMap()['rust'] === f.RESTARRED_WORD_WEIGHT, 'adjustWordMap re-star counts again');

    const restored = mergeStarredWordMap({ rust: 1, deranked: -4 }, [{ title: 'Rust Deranked Guide' }]);
    assert(restored['rust'] === f.RESTORED_STAR_WEIGHT, 'a like lifts a decayed positive back to the star weight');
    assert(restored['deranked'] === -f.DERANKED_WORD_WEIGHT, 'a like leaves a deranked word negative');
    assert(restored['guide'] === f.LEARNED_STAR_WEIGHT, 'a like teaches a word the map never had');
    assert(mergeStarredWordMap({}, [{ title: 'Rust' }])['rust'] === f.SEEDED_STAR_WEIGHT, 'a like seeds an empty map');
    assert(
        titleHasLearnedWord('Rust Guide', { rust: 0.5 }) === true,
        'titleHasLearnedWord sees a decayed weight as learned',
    );
    assert(titleHasLearnedWord('Zebra Guide', { rust: 4 }) === false, 'titleHasLearnedWord ignores unknown words');

    adjustWordWeight('rust', 1);
    assert(loadWordMap()['rust'] === f.WORD_WEIGHT_AFTER_STEP, 'adjustWordWeight adds one step');
    adjustWordWeight('rust', -f.WORD_WEIGHT_STEP);
    assert(loadWordMap()['rust'] === undefined, 'adjustWordWeight removes the entry at zero');
    adjustWordWeight('rare', -1);
    assert(loadWordMap()['rare'] === -1, 'adjustWordWeight keeps negative weights');
    adjustWordWeight('', 1);
    adjustWordWeight('rare', 0);
    assert(loadWordMap()['rare'] === -1, 'adjustWordWeight ignores empty words and zero steps');

    // Decay prunes below 0.125 and leaves the counted id behind. The article
    // must be able to teach its words again, or the model stays dead forever.
    saveWordMap({});
    mem.set('times-up:word-map-ids', JSON.stringify(['a2']));
    adjustWordMap('Kubernetes Rust', f.STAR_WEIGHT_STEP, 'a2');
    assert(
        loadWordMap()['kubernetes'] === f.RETEACHED_K8S_WEIGHT,
        'a counted article re-teaches words decay pruned away',
    );
    adjustWordMap('Kubernetes Rust', f.STAR_WEIGHT_STEP, 'a2');
    assert(
        loadWordMap()['kubernetes'] === f.RETEACHED_K8S_WEIGHT,
        're-teaching a counted article does not double its weight',
    );
    // An unstar must not invent a dislike for a word decay already forgot.
    saveWordMap({});
    mem.set('times-up:word-map-ids', JSON.stringify(['a3']));
    adjustWordMap('Pruned Topic', -f.STAR_WEIGHT_STEP, 'a3');
    assert(Object.keys(loadWordMap()).length === 0, 'an unstar does not invent a negative for a pruned word');
    assert(loadWordMapIds().includes('a3') === false, 'an unstar still releases the counted id');
    // Decay can lower a star weight without pruning it. Unstarring the full
    // star step would then leave the reader with a dislike they never gave.
    saveWordMap({ rust: 2 });
    mem.set('times-up:word-map-ids', JSON.stringify(['a4']));
    adjustWordMap('Rust Performance', -f.STAR_WEIGHT_STEP, 'a4');
    assert(loadWordMap()['rust'] === undefined, 'an unstar clamps a decayed positive to zero');
    // A derank is an explicit dislike; an unstar must not deepen or erase it.
    saveWordMap({ rust: -3 });
    mem.set('times-up:word-map-ids', JSON.stringify(['a5']));
    adjustWordMap('Rust Performance', -f.STAR_WEIGHT_STEP, 'a5');
    assert(loadWordMap()['rust'] === -f.UNSTAR_DERANK_DEPTH, 'an unstar never deepens an existing derank');

    const { articleKeywordsOf } = await import('../../src/services/discover/keywords');
    const plain = articleKeywordsOf('Battery storage grid', undefined, undefined, {});
    assert(
        plain.length === f.PLAIN_KEYWORD_COUNT && plain.some((k) => k.word === 'battery'),
        'article keywords come from the text without a learned map',
    );
    const learned = articleKeywordsOf('Battery storage grid', undefined, undefined, { grid: 4 });
    assert(
        learned[0]?.word === 'grid' && learned[0]?.score === f.LEARNED_WORD_SCORE,
        'learned words sort first in article keywords',
    );
    const derankedWords = articleKeywordsOf('Battery storage grid', undefined, undefined, { grid: -2 });
    assert(
        derankedWords[0]?.word === 'grid' && derankedWords[0]?.score === -2,
        'deranked words stay in the article keyword list',
    );
    assert(
        articleKeywordsOf('Battery storage grid', undefined, undefined, {}, 2).length === 2,
        'article keywords honor the cap',
    );

    mem.set('times-up:hide-read-by-folder', JSON.stringify({ f1: true }));
    assert(isHideReadFolder('f1') === true, 'hide-read lookup follows the folder toggle');
    assert(isHideReadFolder('f2') === false, 'hide-read lookup defaults to false');

    const candidates = [
        { id: 'a1', title: 'Rust Kubernetes Guide', feedId: 'fa', hot: 10 },
        { id: 'a2', title: 'Zebra News', feedId: 'fb', hot: 5 },
        { id: 'a3', title: 'Rust Performance Tips', feedId: 'fa', hot: 8 },
    ];
    const full = toDecisionState(candidates, wordMap, { 'aff:feed:fa': 3 }, f.DECISION_STATE_BUDGET);
    const parsedFull = JSON.parse(full) as {
        candidates: Array<{ id: string; title: string; feed: string; hot: number }>;
    };
    assert(
        parsedFull.candidates.length === f.CANDIDATE_COUNT,
        'toDecisionState keeps all candidates when under budget',
    );
    assert(
        parsedFull.candidates[0]!.feed === 'fa' && typeof parsedFull.candidates[0]!.hot === 'number',
        'toDecisionState candidates carry feed and hot',
    );
    const tight = toDecisionState(candidates, wordMap, { 'aff:feed:fa': 3 }, f.TIGHT_STATE_BUDGET);
    assert(tight.length <= f.TIGHT_STATE_BUDGET, 'toDecisionState never exceeds maxChars');
    const parsedTight = JSON.parse(tight) as {
        candidates: Array<{ id: string; title: string; feed: string; hot: number }>;
    };
    assert(
        parsedTight.candidates.length < parsedFull.candidates.length,
        'toDecisionState drops whole candidates over budget',
    );
    for (const c of parsedTight.candidates) {
        assert(
            typeof c.id === 'string' &&
                typeof c.title === 'string' &&
                typeof c.feed === 'string' &&
                typeof c.hot === 'number',
            'toDecisionState never truncates mid-article',
        );
    }

    const rankMap = buildWordMap([{ title: 'Rust Performance' }], []);
    const ranked = rankInteresting(
        [
            { id: 'b', title: 'Zebra News' },
            { id: 'a', title: 'Rust Performance' },
        ],
        rankMap,
    );
    assert(ranked.map((a) => a.id).join(',') === 'a,b', 'rankInteresting orders by score desc');
    const tiedRank = rankInteresting(
        [
            { id: 'b', title: 'Rust Guide' },
            { id: 'a', title: 'Rust Guide' },
        ],
        rankMap,
    );
    assert(tiedRank.map((a) => a.id).join(',') === 'a,b', 'rankInteresting tiebreaks on id');
    assert(rankInteresting([], rankMap).length === 0, 'rankInteresting handles empty input');
    const rankSrc = [
        { id: 'b', title: 'Zebra News' },
        { id: 'a', title: 'Rust Performance' },
    ];
    rankInteresting(rankSrc, rankMap);
    assert(rankSrc[0]!.id === 'b', 'rankInteresting does not mutate the input');

    const { parsePath, viewToPath } = await import('../../src/packages/core/router');
    const parsed = parsePath('/interesting/f1');
    assert(
        parsed.kind === 'interesting' && parsed.id === 'f1',
        '#/interesting/:id parses to the Interesting view for that folder',
    );
    assert(viewToPath({ kind: 'interesting', id: 'f1' }) === '/interesting/f1', 'Interesting view round-trips to path');
    assert(
        parsePath('/folder/f1').kind === 'folder' && viewToPath({ kind: 'folder', id: 'f1' }) === '/folder/f1',
        'folder view still round-trips',
    );
}

// ---- engagement: read time, dwell, shares, summaries, originals ----
{
    const {
        BOUNCE_WEIGHT,
        DWELL_CAP,
        OPEN_READ_CAP,
        SHARE_WORD_CAP,
        SUMMARY_WORD_CAP,
        dwellWeight,
        expandedReadWeight,
    } = await import('../../src/services/interests/engagement');
    assert(expandedReadWeight(2, true) === BOUNCE_WEIGHT, 'a sub-three-second dismissed open counts as a bounce');
    assert(expandedReadWeight(2, false) === 0, 'moving on is never a bounce, no matter how fast');
    assert(
        expandedReadWeight(f.EXPANDED_READ_SECONDS, true) === 2,
        'thirty seconds of expanded reading weighs one step',
    );
    assert(
        expandedReadWeight(f.EXPANDED_CAP_SECONDS, false) === f.EXPANDED_CAP_WEIGHT,
        'expanded reading caps instead of compounding',
    );
    assert(expandedReadWeight(Number.NaN, true) === 0, 'expanded reading ignores non-finite input');
    assert(dwellWeight(f.SUB_STEP_DWELL_SECONDS) === 0, 'dwell under a step accrues nothing');
    assert(dwellWeight(f.MINUTE_DWELL_SECONDS) === 1, 'dwell accrues per minute');
    assert(dwellWeight(f.DWELL_CAP_SECONDS) === DWELL_CAP, 'dwell caps instead of compounding');

    const shims = globalThis as Record<string, unknown>;
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    const { accrueEngagement, loadEngagementTotals, loadWordMap } = await import(
        '../../src/services/interests/interesting-settings'
    );
    accrueEngagement('Rust Performance', f.OPEN_READ_ACCRUAL, 'a1', OPEN_READ_CAP, 'open');
    assert(loadWordMap()['rust'] === f.ACCRUED_WORD_WEIGHT, 'accrual teaches the word map');
    assert(loadEngagementTotals()['a1:open'] === f.ACCRUED_LIFETIME_TOTAL, 'accrual ledgers the lifetime total');
    accrueEngagement('Rust Performance', f.SECOND_OPEN_ACCRUAL, 'a1', OPEN_READ_CAP, 'open');
    assert(loadEngagementTotals()['a1:open'] === OPEN_READ_CAP, 'accrual clamps the lifetime total at the cap');
    assert(loadWordMap()['rust'] === OPEN_READ_CAP, 'accrual only applies the unclamped slice');
    accrueEngagement('Rust Performance', 2, 'a1', OPEN_READ_CAP, 'open');
    assert(loadWordMap()['rust'] === OPEN_READ_CAP, 'accrual at the cap is a no-op');
    accrueEngagement('Zebra News', -1, 'z1', OPEN_READ_CAP, 'open');
    assert(loadEngagementTotals()['z1:open'] === BOUNCE_WEIGHT, 'bounces ledger negative');
    accrueEngagement('Zebra News', -f.NEGATIVE_ACCRUAL, 'z1', 2, 'open');
    assert(loadEngagementTotals()['z1:open'] === -2, 'accrual floors the lifetime total');
    accrueEngagement('Ignored', 0, 'i1', f.IGNORED_ACCRUAL_CAP, 'open');
    assert(loadEngagementTotals()['i1:open'] === undefined, 'zero-weight accrual writes nothing');
    accrueEngagement('Mixed Signals', f.SHARE_ACCRUAL, 'm1', SHARE_WORD_CAP, 'share');
    accrueEngagement('Mixed Signals', f.SUMMARY_ACCRUAL, 'm1', SUMMARY_WORD_CAP, 'summary');
    assert(
        loadWordMap()['mixed'] === f.MIXED_WORD_WEIGHT && loadWordMap()['signals'] === f.MIXED_WORD_WEIGHT,
        'a low-cap signal adds to weight a high-cap signal earned',
    );
    assert(
        loadEngagementTotals()['m1:share'] === f.SHARE_LEDGER_TOTAL &&
            loadEngagementTotals()['m1:summary'] === f.SUMMARY_LEDGER_TOTAL,
        'each signal ledgers under its own cap',
    );

    const { noteDerank, noteOriginal, noteShare, noteSummary } = await import('../../src/packages/data/mutations');
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
    shims['window'] = { dispatchEvent: () => false };
    const store = shims['localStorage'] as { setItem: (k: string, v: string) => void };
    store.setItem(
        'times-up.auth.tokens',
        JSON.stringify({
            access: 'test-access',
            refresh: 'r',
            exp: Math.floor(Date.now() / f.MILLIS_PER_SECOND) + f.TOKEN_TTL_SECONDS,
        }),
    );
    const seen: Array<{ url: string; body: string | null }> = [];
    shims['fetch'] = async (url: unknown, init?: { body?: unknown }) => {
        seen.push({ url: String(url), body: typeof init?.body === 'string' ? init.body : null });
        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    };
    try {
        noteShare('s1', 'Shared Rust Story');
        noteSummary('u1', 'Summarized Rust Guide');
        noteOriginal('o1', 'Original Rust Post');
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert(loadWordMap()['shared'] === f.SHARE_WORD_WEIGHT, 'a share teaches the word map two stars of weight');
        assert(
            loadWordMap()['summarized'] === f.SUMMARY_WORD_WEIGHT,
            'a summary teaches the word map a star of weight',
        );
        assert(loadWordMap()['original'] === 2, 'opening the original teaches the word map');
        assert(
            loadEngagementTotals()['s1:share'] === SHARE_WORD_CAP - f.SHARE_LEDGER_REMAINDER,
            'a share ledgers under its own cap',
        );
        const { isDeranked, loadDerankedIds } = await import('../../src/services/interests/interesting-settings');
        noteDerank('d1', 'Deranked Rust Story', true);
        assert(isDeranked('d1') === true, 'derank records the preference');
        assert(loadWordMap()['deranked'] === -f.DERANK_WORD_WEIGHT, 'derank counts the anti-star against the words');
        assert(loadEngagementTotals()['d1:derank'] === -f.DERANK_LEDGER_TOTAL, 'derank ledgers the negative slice');
        noteDerank('d1', 'Deranked Rust Story', true);
        assert(loadWordMap()['deranked'] === -f.DERANK_WORD_WEIGHT, 'deranking twice does not double count');
        noteDerank('d1', 'Deranked Rust Story', false);
        assert(isDeranked('d1') === false, 'untoggling clears the preference');
        assert(loadWordMap()['deranked'] === undefined, 'untoggling pays the weight back');
        mem.set('times-up:deranked-ids', 'oops');
        assert(loadDerankedIds().length === 0, 'deranked ids fall back to [] on invalid JSON');
        const { decayLearnedIfDue } = await import('../../src/services/interests/interesting-settings');
        const { meetsInterestingBar } = await import('../../src/services/interests/interesting-words');
        assert(
            meetsInterestingBar(f.INTERESTING_BAR_SCORE) === true,
            'positively scored articles make the Interesting view',
        );
        assert(meetsInterestingBar(0) === false, 'unknown articles do not make the Interesting view');
        assert(meetsInterestingBar(-1) === false, 'deranked articles do not make the Interesting view');
        const many: Record<string, number> = { keep: 8, drop: 1, neg: -4 };
        for (let i = 0; i < f.MANY_FILLER_COUNT; i++) many[`filler${i}`] = 1;
        mem.set('times-up:word-map', JSON.stringify(many));
        mem.set('times-up:engagement-totals', JSON.stringify({ 'x:open': 8, 'y:open': 0.1 }));
        mem.set('times-up:engagement-decayed-at', String(Date.now() - f.DECAY_AGE_HOURS * f.MILLIS_PER_HOUR));
        mem.delete('times-up:no-sub:word-map');
        mem.delete('times-up:no-sub:engagement-totals');
        mem.delete('times-up:no-sub:engagement-decayed-at');
        decayLearnedIfDue(Date.now());
        const decayed = loadWordMap();
        assert(decayed['keep'] === f.DECAYED_KEEP_WEIGHT, 'a stale map halves instead of flattening the ranking');
        assert(decayed['neg'] === -2, 'decay keeps the sign of deranked words');
        assert(Object.keys(decayed).length === f.DECAYED_WORD_LIMIT, 'decay prunes the map to its strongest words');
        const decayedTotals = loadEngagementTotals();
        assert(decayedTotals['x:open'] === f.DECAYED_LIFETIME_TOTAL, 'lifetime totals decay with the map');
        assert(decayedTotals['y:open'] === undefined, 'decay forgets dust');
        decayLearnedIfDue(Date.now());
        assert(loadWordMap()['keep'] === f.DECAY_KEEP_WEIGHT, 'decay runs at most once a day');
        const affinityPosts = seen.filter((s) => s.url.includes('/api/affinity'));
        assert(
            affinityPosts.some((s) => (s.body ?? '').includes('"amount":8')),
            'a share posts the share affinity amount',
        );
        assert(
            affinityPosts.some((s) => (s.body ?? '').includes('"amount":4')),
            'a summary posts the summary affinity amount',
        );
    } finally {
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
    }
}

// ---- selectivity: the auto bar filters broad maps, the slider persists ----
{
    const {
        clampInterestingStrictness,
        DEFAULT_INTERESTING_STRICTNESS,
        selectInteresting,
        strictnessKeepFraction,
        strictnessMinScore,
    } = await import('../../src/services/interests/interesting-words');
    const { loadInterestingStrictness, saveInterestingStrictness } = await import(
        '../../src/services/interests/interesting-settings'
    );
    const { emptyTextFor } = await import('../../src/web-components/article-list/render/article-list-render');

    assert(DEFAULT_INTERESTING_STRICTNESS === f.DEFAULT_STRICTNESS, 'selectivity defaults to the middle');
    assert(clampInterestingStrictness(f.HIGH_STRICTNESS_INPUT) === f.MAX_STRICTNESS, 'selectivity clamps high');
    assert(clampInterestingStrictness(-f.NEGATIVE_STRICTNESS) === 0, 'selectivity clamps low');
    assert(clampInterestingStrictness(Number.NaN) === f.DEFAULT_STRICTNESS, 'selectivity falls back on garbage');
    assert(strictnessKeepFraction(0) === 1, 'loose keeps every positive');
    assert(
        Math.abs(strictnessKeepFraction(f.MAX_STRICTNESS) - f.STRICT_KEEP_FRACTION) < f.FLOAT_EPSILON,
        'strict keeps a tenth',
    );
    assert(strictnessMinScore(0) === 0, 'loose has no absolute floor');
    assert(strictnessMinScore(f.DEFAULT_STRICTNESS) === f.DEFAULT_MIN_SCORE, 'default floor needs a real match');

    const broadMap = { news: 2, story: 2, update: 2 };
    const batch = Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, title: `News Story Update ${i}` }));
    const loose = selectInteresting(batch, broadMap, 0);
    assert(loose.length === 60, 'loose keeps a broad batch whole');
    const auto = selectInteresting(batch, broadMap, f.DEFAULT_STRICTNESS);
    assert(auto.length > 0 && auto.length < 60, 'the default auto bar hides something on a broad map');
    const strict = selectInteresting(batch, broadMap, f.MAX_STRICTNESS);
    assert(strict.length < auto.length, 'strict hides more than the default');
    assert(strict.length >= 1, 'strict still shows the best match');
    const weakEmpty = selectInteresting(batch, { news: 1, story: 1, update: 1 }, f.MAX_STRICTNESS);
    assert(weakEmpty.length === 0, 'an absolute floor can empty only when every match is weak');

    const tiny = [
        { id: 'a', title: 'Rust Guide' },
        { id: 'b', title: 'Zebra News' },
    ];
    const tinyKept = selectInteresting(tiny, { rust: 4 }, f.DEFAULT_STRICTNESS);
    assert(tinyKept.length === 1 && tinyKept[0]!.id === 'a', 'small batches keep positives without over-filtering');

    const shims = globalThis as Record<string, unknown>;
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    assert(loadInterestingStrictness('f1') === f.DEFAULT_STRICTNESS, 'selectivity defaults per folder');
    saveInterestingStrictness('f1', f.CUSTOM_STRICTNESS);
    assert(loadInterestingStrictness('f1') === f.CUSTOM_STRICTNESS, 'selectivity round-trips per folder');
    assert(loadInterestingStrictness('f2') === f.DEFAULT_STRICTNESS, 'one folder never moves another');
    saveInterestingStrictness('f1', f.HIGH_STRICTNESS_INPUT);
    assert(loadInterestingStrictness('f1') === f.MAX_STRICTNESS, 'selectivity persists clamped');
    mem.set('times-up:interesting-strictness', 'oops');
    assert(loadInterestingStrictness('f1') === f.DEFAULT_STRICTNESS, 'selectivity falls back on invalid JSON');

    assert(
        emptyTextFor(false, false, true) === 'Nothing here yet. Star articles to teach this view what you like.',
        'cold Interesting start still invites starring',
    );
    assert(
        emptyTextFor(false, false, true, true) === 'Nothing meets this selectivity — lower it to see more.',
        'a filtered-empty Interesting view names the slider',
    );

    const { fetchTopicSignals, parseTopicSignals, setTopicSignalsForTest, topicKeysOfTitle } = await import(
        '../../src/services/interests/topics/topic-signals'
    );
    assert(
        topicKeysOfTitle('Ocean warming study released').includes('phrase:ocean warming'),
        'topic keys derive from titles',
    );
    const parsedSignals = parseTopicSignals([
        { topicKey: 'word:ocean', label: 'Ocean', volume: 'more', framing: 'supportive', handledAt: '', updatedAt: '' },
        { topicKey: 'word:bad', volume: 'loud', framing: 'any' },
    ]);
    assert(parsedSignals.length === 1, 'invalid topic signals are dropped');
    const signalCalls: Array<{ url: string; headers: Record<string, string> }> = [];
    const signalFetch = async (url: string, init?: RequestInit) => {
        signalCalls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
        return { ok: true, json: async () => parsedSignals };
    };
    const fetchedSignals = await fetchTopicSignals('https://silo.example/api', 'tok', signalFetch as never);
    assert(signalCalls[0]?.url === 'https://silo.example/api/users/me/topic-signals', 'topic signals URL');
    assert(signalCalls[0]?.headers['Authorization'] === 'Bearer tok', 'topic signals send bearer');
    assert(signalCalls[0]?.headers['X-Api-Version'] === '1', 'topic signals send api version');
    assert(fetchedSignals?.length === 1, 'topic signals parse');
    assert(
        ((await fetchTopicSignals('https://silo.example/api', '', signalFetch as never)) ?? []).length === 0,
        'topic signals need token',
    );
    const failedSignals = await fetchTopicSignals('https://silo.example/api', 'tok', (async () => ({
        ok: false,
        json: async () => [],
    })) as never);
    assert(failedSignals === null, 'failed topic signal fetch is distinct from an empty list');
    const moreOcean = parsedSignals[0]!;
    const oceanMore = selectInteresting(
        [
            { id: 'o1', title: 'Ocean warming study released' },
            { id: 'b1', title: 'Budget talks continue' },
        ],
        {},
        f.DEFAULT_STRICTNESS,
        [moreOcean],
    );
    assert(oceanMore.length === 1 && oceanMore[0]!.id === 'o1', 'more topic surfaces matching article');
    const oceanMuted = selectInteresting(
        [{ id: 'o1', title: 'Ocean warming study released' }],
        { ocean: 4, warming: 4 },
        f.DEFAULT_STRICTNESS,
        [{ ...moreOcean, volume: 'mute' }],
    );
    assert(oceanMuted.length === 0, 'mute topic removes matching article');
    const oceanLess = selectInteresting(
        [{ id: 'o1', title: 'Ocean warming study released' }],
        { ocean: 4, warming: 4 },
        f.DEFAULT_STRICTNESS,
        [{ ...moreOcean, volume: 'less' }],
    );
    assert(oceanLess.length === 0, 'less topic penalizes matching article');
    const framingBatch = [
        { id: 'a', title: 'Ocean warming study', topicFraming: 'supportive' },
        { id: 'b', title: 'Ocean warming study', topicFraming: 'opposing' },
    ];
    const framedPick = selectInteresting(framingBatch, { ocean: 1, warming: 1 }, 0, [moreOcean]);
    assert(framedPick[0]?.id === 'a', 'framing preference favors matching article framing');
    setTopicSignalsForTest([]);
}
