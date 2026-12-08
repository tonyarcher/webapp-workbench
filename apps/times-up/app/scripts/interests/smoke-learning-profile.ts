// Privacy dashboard smoke: learned-profile reader, signal switches, decay,
// star-seeding gate, export shape, and one-tap forget.
import { assert } from '../smoke-assert';
import type { Article } from '../../src/packages/core/types';

const RUST_BASE_WEIGHT = 4;
const STAR_SEED_WEIGHT = 4;
const DWELL_LEDGER_TOTAL = 5;
const DWELL_WORD_WEIGHT = 5;
const ENGAGEMENT_EVENT_TIME = 100;
const DWELL_ENGAGEMENT_AMOUNT = 5;
const SAMPLE_NEGATIVE_WEIGHT = 2.5;
const SAMPLE_POSITIVE_WEIGHT = 8;
const FIXED_NOW_MS = 1_700_000_000_000;
const EXPORTED_WORD_COUNT = 3;
const ONE_DAY_MS = 86_400_000;
const DWELL_TOTAL = 3;
const SHARE_TOTAL = 8;
const WELL_FORMED_RECORD_COUNT = 3;

{
    const shims = globalThis as Record<string, unknown>;
    const realWindow = shims['window'];
    const realStorage = shims['localStorage'];
    const mem = new Map<string, string>();
    shims['localStorage'] = {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
    };
    shims['window'] = { dispatchEvent: () => false };
    const store = shims['localStorage'] as {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
        removeItem: (k: string) => void;
    };

    try {
        const {
            PROFILE_EXPORT_VERSION,
            buildProfileExport,
            formatWeight,
            loadLearningProfile,
            parseEngagementKey,
            profileFileName,
            serializeLearningProfile,
        } = await import('../../src/services/interests/learning-profile');
        const { LEARNING_SIGNALS, isSignalEnabled, loadSignalToggles, setSignalEnabled } = await import(
            '../../src/services/interests/learning-signals'
        );
        const {
            accrueEngagement,
            decayLearnedIfDue,
            forgetLearning,
            loadDerankedIds,
            loadEngagementTotals,
            loadWordMap,
            saveWordMap,
        } = await import('../../src/services/interests/interesting-settings');

        // ---- switches default on and round-trip ----
        const defaults = loadSignalToggles();
        assert(
            LEARNING_SIGNALS.every((spec) => defaults[spec.kind] === true),
            'every learning signal defaults on',
        );
        setSignalEnabled('dwell', false);
        assert(isSignalEnabled('dwell') === false, 'a switched-off signal reads off');
        assert(isSignalEnabled('star') === true, 'switching one signal leaves the rest on');
        store.setItem('times-up:learning-signals', 'not json');
        assert(
            LEARNING_SIGNALS.every((spec) => loadSignalToggles()[spec.kind] === true),
            'malformed switches fall back to every signal on',
        );

        // ---- engagement ledger keys parse, corrupt entries drop ----
        const share = parseEngagementKey('a1:share');
        assert(share?.articleId === 'a1' && share.kind === 'share', 'engagement keys split article from kind');
        assert(parseEngagementKey('broken') === null, 'a key with no kind is ignored');
        assert(parseEngagementKey('a1:unknown') === null, 'an unknown kind is ignored');
        assert(parseEngagementKey('a:1:open')?.articleId === 'a:1', 'the last colon splits even a colon-bearing id');

        // ---- rigged profile: words, totals, deranks, decay ----
        mem.clear();
        saveWordMap({ rust: 8, kubernetes: 4, crypto: -6 });
        store.setItem(
            'times-up:engagement-totals',
            JSON.stringify({ 'a1:share': 8, 'a1:dwell': 3, 'b2:open': 1, broken: 9 }),
        );
        store.setItem('times-up:deranked-ids', JSON.stringify(['a9', 'b8']));
        store.setItem('times-up:engagement-decayed-at', '1700000000000');
        const profile = loadLearningProfile();
        assert(profile.words.map((w) => w.word).join(',') === 'rust,crypto,kubernetes', 'words sort by strength');
        assert(profile.records.length === WELL_FORMED_RECORD_COUNT, 'only well-formed ledger entries are counted');
        assert(
            profile.totalsByKind.share === SHARE_TOTAL && profile.totalsByKind.dwell === DWELL_TOTAL,
            'totals group by kind',
        );
        assert(profile.recordCountByKind.share === 1 && profile.recordCountByKind.open === 1, 'records count by kind');
        assert(profile.derankedIds.join(',') === 'a9,b8', 'deranked ids reach the dashboard');
        assert(profile.decayAt === FIXED_NOW_MS, 'the decay clock reaches the dashboard');
        assert(profile.decayIntervalMs === ONE_DAY_MS, 'decay interval is one day');
        assert(profile.toggles.star === true, 'the profile carries the signal switches');

        // ---- export shape is stable ----
        const exported = buildProfileExport(profile, FIXED_NOW_MS);
        assert(exported.version === PROFILE_EXPORT_VERSION, 'export carries the schema version');
        assert(exported.exportedAt === '2023-11-14T22:13:20.000Z', 'export stamps an ISO time');
        assert(exported.decay.lastAt === '2023-11-14T22:13:20.000Z', 'export stamps decay as ISO');
        assert(
            exported.words.length === EXPORTED_WORD_COUNT && exported.derankedArticleIds.length === 2,
            'export carries the profile',
        );
        const reparsed = JSON.parse(serializeLearningProfile(profile, FIXED_NOW_MS)) as {
            signals: Record<string, boolean>;
        };
        assert(reparsed.signals['star'] === true, 'serialized export keeps signal switches');
        assert(
            profileFileName(FIXED_NOW_MS) === 'times-up-learning-profile-2023-11-14.json',
            'export filename is dated',
        );
        assert(
            formatWeight(SAMPLE_POSITIVE_WEIGHT) === '+8' && formatWeight(-SAMPLE_NEGATIVE_WEIGHT) === '-2.5',
            'weights show their sign',
        );

        // ---- a switched-off signal accrues nothing ----
        mem.clear();
        setSignalEnabled('dwell', false);
        accrueEngagement('Rust Tools', DWELL_ENGAGEMENT_AMOUNT, 'c3', ENGAGEMENT_EVENT_TIME, 'dwell');
        assert(Object.keys(loadWordMap()).length === 0, 'a switched-off signal teaches no words');
        assert(Object.keys(loadEngagementTotals()).length === 0, 'a switched-off signal writes no ledger');
        setSignalEnabled('dwell', true);
        accrueEngagement('Rust Tools', DWELL_ENGAGEMENT_AMOUNT, 'c3', ENGAGEMENT_EVENT_TIME, 'dwell');
        assert(
            loadWordMap()['rust'] === DWELL_WORD_WEIGHT && loadWordMap()['tools'] === DWELL_WORD_WEIGHT,
            're-enabled dwell teaches again',
        );
        assert(loadEngagementTotals()['c3:dwell'] === DWELL_LEDGER_TOTAL, 're-enabled dwell records the ledger entry');

        // ---- a switched-off decay freezes the map ----
        mem.clear();
        saveWordMap({ rust: 4 });
        store.setItem('times-up:engagement-decayed-at', '1');
        setSignalEnabled('decay', false);
        decayLearnedIfDue(Date.now());
        assert(loadWordMap()['rust'] === RUST_BASE_WEIGHT, 'decay off leaves weights alone');
        assert(store.getItem('times-up:engagement-decayed-at') === '1', 'decay off does not move the clock');
        setSignalEnabled('decay', true);
        decayLearnedIfDue(Date.now());
        assert(loadWordMap()['rust'] === 2, 'decay on halves the weight');
        assert(store.getItem('times-up:engagement-decayed-at') !== '1', 'decay on moves the clock');

        // ---- star learning off stops seeding from likes ----
        const { interestingWordMapOf } = await import(
            '../../src/web-components/article-list/interesting/article-list-interesting'
        );
        const starredArticle = {
            id: 'z1',
            feedId: 'f1',
            guid: 'z1',
            title: 'Zebra Painting',
            published: 0,
            fetchedAt: 0,
            read: 0,
            starred: true,
            popularity: 0,
            hot: 0,
        } as Article;
        mem.clear();
        saveWordMap({ rust: 4 });
        setSignalEnabled('star', true);
        const withStars = interestingWordMapOf([starredArticle], [{ title: 'Kubernetes Notes' }]);
        assert(
            withStars['zebra'] === STAR_SEED_WEIGHT && withStars['kubernetes'] === STAR_SEED_WEIGHT,
            'star learning seeds likes',
        );
        setSignalEnabled('star', false);
        const withoutStars = interestingWordMapOf([starredArticle], [{ title: 'Kubernetes Notes' }]);
        assert(
            withoutStars['rust'] === RUST_BASE_WEIGHT && withoutStars['zebra'] === undefined,
            'star learning off leaves the cached map alone',
        );

        // ---- one-tap forget clears learned state, keeps choices ----
        mem.clear();
        saveWordMap({ rust: 4 });
        store.setItem('times-up:deranked-ids', JSON.stringify(['a9']));
        store.setItem('times-up:engagement-totals', JSON.stringify({ 'a9:share': 4 }));
        store.setItem('times-up:word-map-ids', JSON.stringify(['a9']));
        store.setItem('times-up:engagement-decayed-at', '5');
        store.setItem('times-up:interesting-counts', JSON.stringify({ f1: 3 }));
        store.setItem('times-up:interesting-shadow', JSON.stringify({ f1: true }));
        setSignalEnabled('dwell', false);
        forgetLearning();
        assert(Object.keys(loadWordMap()).length === 0, 'forget clears the word map');
        assert(Object.keys(loadEngagementTotals()).length === 0, 'forget clears the ledger');
        assert(loadDerankedIds().length === 0, 'forget clears deranks');
        assert(store.getItem('times-up:word-map-ids') === null, 'forget clears the counted ids');
        assert(store.getItem('times-up:engagement-decayed-at') === null, 'forget clears the decay clock');
        assert(store.getItem('times-up:interesting-counts') === null, 'forget clears the badge counts');
        assert(isSignalEnabled('dwell') === false, 'forget keeps the signal switches');
        assert(store.getItem('times-up:interesting-shadow') !== null, 'forget keeps folder settings');
    } finally {
        if (realWindow === undefined) delete shims['window'];
        else shims['window'] = realWindow;
        if (realStorage === undefined) delete shims['localStorage'];
        else shims['localStorage'] = realStorage;
    }
}
