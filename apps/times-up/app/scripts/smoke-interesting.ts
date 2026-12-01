// Interesting-filter smoke: word maps, settings persistence, scoring, decision state, router.
import { assert } from './smoke-assert';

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
    } = await import('../src/services/interesting-words');
    const {
        adjustWordMap,
        adjustWordWeight,
        isHideReadFolder,
        loadInterestingShadow,
        loadWordMap,
        loadWordMapIds,
        saveInterestingShadow,
        saveWordMap,
    } = await import('../src/services/interesting-settings');

    assert(
        extractWords('The Quick, Brown Fox!').join(',') === 'quick,brown,fox',
        'extractWords lowercases and drops stopwords',
    );
    assert(extractWords('Go to Mars').join(',') === 'mars', 'extractWords drops short tokens and stopwords');
    assert(extractWords('the and of').length === 0, 'extractWords empties glue-only titles');

    const starredTitles = [{ title: 'Kubernetes Rust Performance' }];
    const readTitles = [{ title: 'Kubernetes News Roundup' }];
    const wordMap = buildWordMap(starredTitles, readTitles);
    assert(wordMap['kubernetes'] === 5, 'buildWordMap adds star weight 4 and read weight 1');
    assert(wordMap['rust'] === 4, 'buildWordMap star-only word weighs 4');
    assert(wordMap['news'] === 1, 'buildWordMap read-only word weighs 1');

    assert(
        interestingScore({ title: 'Rust Kubernetes' }, wordMap) === 4.5,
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
    assert(loadWordMap()['rust'] === 4, 'word map settings round-trip');
    adjustWordMap('Rust Performance', 4);
    assert(loadWordMap()['rust'] === 8, 'adjustWordMap adds star weight to cached words');
    adjustWordMap('Rust Performance', -8);
    assert(loadWordMap()['rust'] === undefined, 'adjustWordMap clamps to zero and removes the entry');
    mem.set('times-up:word-map', JSON.stringify({ rust: 'lots' }));
    assert(loadWordMap()['rust'] === undefined, 'word map drops non-numeric entries');
    saveWordMap({});
    mem.delete('times-up:word-map-ids');
    adjustWordMap('Rust Performance', 4, 'a1');
    adjustWordMap('Rust Performance', 4, 'a1');
    assert(loadWordMap()['rust'] === 4, 'adjustWordMap counts one article once');
    adjustWordMap('Rust Performance', -4, 'a1');
    assert(loadWordMap()['rust'] === undefined, 'adjustWordMap unstar forgets the id');
    adjustWordMap('Rust Performance', 4, 'a1');
    assert(loadWordMap()['rust'] === 4, 'adjustWordMap re-star counts again');

    const restored = mergeStarredWordMap({ rust: 1, deranked: -4 }, [{ title: 'Rust Deranked Guide' }]);
    assert(restored['rust'] === 4, 'a like lifts a decayed positive back to the star weight');
    assert(restored['deranked'] === -4, 'a like leaves a deranked word negative');
    assert(restored['guide'] === 4, 'a like teaches a word the map never had');
    assert(mergeStarredWordMap({}, [{ title: 'Rust' }])['rust'] === 4, 'a like seeds an empty map');
    assert(
        titleHasLearnedWord('Rust Guide', { rust: 0.5 }) === true,
        'titleHasLearnedWord sees a decayed weight as learned',
    );
    assert(titleHasLearnedWord('Zebra Guide', { rust: 4 }) === false, 'titleHasLearnedWord ignores unknown words');

    adjustWordWeight('rust', 1);
    assert(loadWordMap()['rust'] === 5, 'adjustWordWeight adds one step');
    adjustWordWeight('rust', -5);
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
    adjustWordMap('Kubernetes Rust', 4, 'a2');
    assert(loadWordMap()['kubernetes'] === 4, 'a counted article re-teaches words decay pruned away');
    adjustWordMap('Kubernetes Rust', 4, 'a2');
    assert(loadWordMap()['kubernetes'] === 4, 're-teaching a counted article does not double its weight');
    // An unstar must not invent a dislike for a word decay already forgot.
    saveWordMap({});
    mem.set('times-up:word-map-ids', JSON.stringify(['a3']));
    adjustWordMap('Pruned Topic', -4, 'a3');
    assert(Object.keys(loadWordMap()).length === 0, 'an unstar does not invent a negative for a pruned word');
    assert(loadWordMapIds().includes('a3') === false, 'an unstar still releases the counted id');
    // Decay can lower a star weight without pruning it. Unstarring the full
    // star step would then leave the reader with a dislike they never gave.
    saveWordMap({ rust: 2 });
    mem.set('times-up:word-map-ids', JSON.stringify(['a4']));
    adjustWordMap('Rust Performance', -4, 'a4');
    assert(loadWordMap()['rust'] === undefined, 'an unstar clamps a decayed positive to zero');
    // A derank is an explicit dislike; an unstar must not deepen or erase it.
    saveWordMap({ rust: -3 });
    mem.set('times-up:word-map-ids', JSON.stringify(['a5']));
    adjustWordMap('Rust Performance', -4, 'a5');
    assert(loadWordMap()['rust'] === -3, 'an unstar never deepens an existing derank');

    const { articleKeywordsOf } = await import('../src/services/keywords');
    const plain = articleKeywordsOf('Battery storage grid', undefined, undefined, {});
    assert(
        plain.length === 3 && plain.some((k) => k.word === 'battery'),
        'article keywords come from the text without a learned map',
    );
    const learned = articleKeywordsOf('Battery storage grid', undefined, undefined, { grid: 4 });
    assert(learned[0]?.word === 'grid' && learned[0]?.score === 4, 'learned words sort first in article keywords');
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
    const full = toDecisionState(candidates, wordMap, { 'aff:feed:fa': 3 }, 100_000);
    const parsedFull = JSON.parse(full) as {
        candidates: Array<{ id: string; title: string; feed: string; hot: number }>;
    };
    assert(parsedFull.candidates.length === 3, 'toDecisionState keeps all candidates when under budget');
    assert(
        parsedFull.candidates[0]!.feed === 'fa' && typeof parsedFull.candidates[0]!.hot === 'number',
        'toDecisionState candidates carry feed and hot',
    );
    const tight = toDecisionState(candidates, wordMap, { 'aff:feed:fa': 3 }, 200);
    assert(tight.length <= 200, 'toDecisionState never exceeds maxChars');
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

    const { parsePath, viewToPath } = await import('../src/router');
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
    } = await import('../src/services/engagement');
    assert(expandedReadWeight(2, true) === BOUNCE_WEIGHT, 'a sub-three-second dismissed open counts as a bounce');
    assert(expandedReadWeight(2, false) === 0, 'moving on is never a bounce, no matter how fast');
    assert(expandedReadWeight(30, true) === 2, 'thirty seconds of expanded reading weighs one step');
    assert(expandedReadWeight(120, false) === 8, 'expanded reading caps instead of compounding');
    assert(expandedReadWeight(Number.NaN, true) === 0, 'expanded reading ignores non-finite input');
    assert(dwellWeight(29) === 0, 'dwell under a step accrues nothing');
    assert(dwellWeight(90) === 1, 'dwell accrues per minute');
    assert(dwellWeight(9_999) === DWELL_CAP, 'dwell caps instead of compounding');

    const shims = globalThis as Record<string, unknown>;
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    const { accrueEngagement, loadEngagementTotals, loadWordMap } = await import(
        '../src/services/interesting-settings'
    );
    accrueEngagement('Rust Performance', 4, 'a1', OPEN_READ_CAP, 'open');
    assert(loadWordMap()['rust'] === 4, 'accrual teaches the word map');
    assert(loadEngagementTotals()['a1:open'] === 4, 'accrual ledgers the lifetime total');
    accrueEngagement('Rust Performance', 8, 'a1', OPEN_READ_CAP, 'open');
    assert(loadEngagementTotals()['a1:open'] === OPEN_READ_CAP, 'accrual clamps the lifetime total at the cap');
    assert(loadWordMap()['rust'] === OPEN_READ_CAP, 'accrual only applies the unclamped slice');
    accrueEngagement('Rust Performance', 2, 'a1', OPEN_READ_CAP, 'open');
    assert(loadWordMap()['rust'] === OPEN_READ_CAP, 'accrual at the cap is a no-op');
    accrueEngagement('Zebra News', -1, 'z1', OPEN_READ_CAP, 'open');
    assert(loadEngagementTotals()['z1:open'] === BOUNCE_WEIGHT, 'bounces ledger negative');
    accrueEngagement('Zebra News', -99, 'z1', 2, 'open');
    assert(loadEngagementTotals()['z1:open'] === -2, 'accrual floors the lifetime total');
    accrueEngagement('Ignored', 0, 'i1', 4, 'open');
    assert(loadEngagementTotals()['i1:open'] === undefined, 'zero-weight accrual writes nothing');
    accrueEngagement('Mixed Signals', 8, 'm1', SHARE_WORD_CAP, 'share');
    accrueEngagement('Mixed Signals', 4, 'm1', SUMMARY_WORD_CAP, 'summary');
    assert(
        loadWordMap()['mixed'] === 12 && loadWordMap()['signals'] === 12,
        'a low-cap signal adds to weight a high-cap signal earned',
    );
    assert(
        loadEngagementTotals()['m1:share'] === 8 && loadEngagementTotals()['m1:summary'] === 4,
        'each signal ledgers under its own cap',
    );

    const { noteDerank, noteOriginal, noteShare, noteSummary } = await import('../src/mutations');
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
    shims['window'] = { dispatchEvent: () => false };
    const store = shims['localStorage'] as { setItem: (k: string, v: string) => void };
    store.setItem(
        'times-up.auth.tokens',
        JSON.stringify({ access: 'test-access', refresh: 'r', exp: Math.floor(Date.now() / 1000) + 900 }),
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
        assert(loadWordMap()['shared'] === 8, 'a share teaches the word map two stars of weight');
        assert(loadWordMap()['summarized'] === 4, 'a summary teaches the word map a star of weight');
        assert(loadWordMap()['original'] === 2, 'opening the original teaches the word map');
        assert(loadEngagementTotals()['s1:share'] === SHARE_WORD_CAP - 8, 'a share ledgers under its own cap');
        const { isDeranked, loadDerankedIds } = await import('../src/services/interesting-settings');
        noteDerank('d1', 'Deranked Rust Story', true);
        assert(isDeranked('d1') === true, 'derank records the preference');
        assert(loadWordMap()['deranked'] === -4, 'derank counts the anti-star against the words');
        assert(loadEngagementTotals()['d1:derank'] === -4, 'derank ledgers the negative slice');
        noteDerank('d1', 'Deranked Rust Story', true);
        assert(loadWordMap()['deranked'] === -4, 'deranking twice does not double count');
        noteDerank('d1', 'Deranked Rust Story', false);
        assert(isDeranked('d1') === false, 'untoggling clears the preference');
        assert(loadWordMap()['deranked'] === undefined, 'untoggling pays the weight back');
        mem.set('times-up:deranked-ids', 'oops');
        assert(loadDerankedIds().length === 0, 'deranked ids fall back to [] on invalid JSON');
        const { decayLearnedIfDue } = await import('../src/services/interesting-settings');
        const { meetsInterestingBar } = await import('../src/services/interesting-words');
        assert(meetsInterestingBar(0.5) === true, 'positively scored articles make the Interesting view');
        assert(meetsInterestingBar(0) === false, 'unknown articles do not make the Interesting view');
        assert(meetsInterestingBar(-1) === false, 'deranked articles do not make the Interesting view');
        const many: Record<string, number> = { keep: 8, drop: 1, neg: -4 };
        for (let i = 0; i < 505; i++) many[`filler${i}`] = 1;
        mem.set('times-up:word-map', JSON.stringify(many));
        mem.set('times-up:engagement-totals', JSON.stringify({ 'x:open': 8, 'y:open': 0.1 }));
        mem.set('times-up:engagement-decayed-at', String(Date.now() - 25 * 3_600_000));
        mem.delete('times-up:no-sub:word-map');
        mem.delete('times-up:no-sub:engagement-totals');
        mem.delete('times-up:no-sub:engagement-decayed-at');
        decayLearnedIfDue(Date.now());
        const decayed = loadWordMap();
        assert(decayed['keep'] === 4, 'a stale map halves instead of flattening the ranking');
        assert(decayed['neg'] === -2, 'decay keeps the sign of deranked words');
        assert(Object.keys(decayed).length === 500, 'decay prunes the map to its strongest words');
        const decayedTotals = loadEngagementTotals();
        assert(decayedTotals['x:open'] === 4, 'lifetime totals decay with the map');
        assert(decayedTotals['y:open'] === undefined, 'decay forgets dust');
        decayLearnedIfDue(Date.now());
        assert(loadWordMap()['keep'] === 4, 'decay runs at most once a day');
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
    } = await import('../src/services/interesting-words');
    const { loadInterestingStrictness, saveInterestingStrictness } = await import(
        '../src/services/interesting-settings'
    );
    const { emptyTextFor } = await import('../src/web-components/article-list/article-list-render');

    assert(DEFAULT_INTERESTING_STRICTNESS === 50, 'selectivity defaults to the middle');
    assert(clampInterestingStrictness(200) === 100, 'selectivity clamps high');
    assert(clampInterestingStrictness(-5) === 0, 'selectivity clamps low');
    assert(clampInterestingStrictness(Number.NaN) === 50, 'selectivity falls back on garbage');
    assert(strictnessKeepFraction(0) === 1, 'loose keeps every positive');
    assert(Math.abs(strictnessKeepFraction(100) - 0.1) < 1e-9, 'strict keeps a tenth');
    assert(strictnessMinScore(0) === 0, 'loose has no absolute floor');
    assert(strictnessMinScore(50) === 0.75, 'default floor needs a real match');

    const broadMap = { news: 2, story: 2, update: 2 };
    const batch = Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, title: `News Story Update ${i}` }));
    const loose = selectInteresting(batch, broadMap, 0);
    assert(loose.length === 60, 'loose keeps a broad batch whole');
    const auto = selectInteresting(batch, broadMap, 50);
    assert(auto.length > 0 && auto.length < 60, 'the default auto bar hides something on a broad map');
    const strict = selectInteresting(batch, broadMap, 100);
    assert(strict.length < auto.length, 'strict hides more than the default');
    assert(strict.length >= 1, 'strict still shows the best match');
    const weakEmpty = selectInteresting(batch, { news: 1, story: 1, update: 1 }, 100);
    assert(weakEmpty.length === 0, 'an absolute floor can empty only when every match is weak');

    const tiny = [
        { id: 'a', title: 'Rust Guide' },
        { id: 'b', title: 'Zebra News' },
    ];
    const tinyKept = selectInteresting(tiny, { rust: 4 }, 50);
    assert(tinyKept.length === 1 && tinyKept[0]!.id === 'a', 'small batches keep positives without over-filtering');

    const shims = globalThis as Record<string, unknown>;
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    assert(loadInterestingStrictness('f1') === 50, 'selectivity defaults per folder');
    saveInterestingStrictness('f1', 80);
    assert(loadInterestingStrictness('f1') === 80, 'selectivity round-trips per folder');
    assert(loadInterestingStrictness('f2') === 50, 'one folder never moves another');
    saveInterestingStrictness('f1', 200);
    assert(loadInterestingStrictness('f1') === 100, 'selectivity persists clamped');
    mem.set('times-up:interesting-strictness', 'oops');
    assert(loadInterestingStrictness('f1') === 50, 'selectivity falls back on invalid JSON');

    assert(
        emptyTextFor(false, false, true) === 'Nothing here yet. Star articles to teach this view what you like.',
        'cold Interesting start still invites starring',
    );
    assert(
        emptyTextFor(false, false, true, true) === 'Nothing meets this selectivity — lower it to see more.',
        'a filtered-empty Interesting view names the slider',
    );
}

// ---- the badge counts interesting unread, never read rows ----
{
    const { computeCount } = await import('../src/services/interesting-counts-refresh');
    const { setInterestingHideRead } = await import('../src/services/interesting-counts');
    const { saveWordMap, saveInterestingStrictness } = await import('../src/services/interesting-settings');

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
    assert(computeCount('f1', batch, {}) === 40, 'the Interesting badge counts the whole ranked batch, not the page');
    const mixed = batch.map((a, i) => ({ ...a, read: (i < 10 ? 1 : 0) as 0 | 1 }));
    assert(computeCount('f1', mixed, {}) === 30, 'read rows never inflate the Interesting badge');
    setInterestingHideRead('f1', true);
    assert(computeCount('f1', mixed, {}) === 30, 'the transient hide-read switch no longer changes the badge');
    setInterestingHideRead('f1', false);
}
