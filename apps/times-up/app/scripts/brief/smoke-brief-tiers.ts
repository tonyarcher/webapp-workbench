// Three-tier briefing smoke: depth selection, link parity, and validation.
import { assert } from '../smoke-assert';
import { BRIEF_TIERS, briefLinkParity, buildBriefTiers, isBriefTier } from '../../src/services/brief/brief-tiers';
import { normalizeEditionJson } from '../../src/services/api';
import { normalizeEditionTiers } from '../../src/services/api/discover/api-editions';
import type { EditionSection } from '../../src/packages/core/types';

const JEV_EXCERPT_SCORE = 0.9;
const MINUTE_TIER_CAP = 3;
const SECTION_EXCERPT_COUNT = 6;
const TOP_SECTION_SCORE = 9;
const BRIEF_TIER_COUNT = 3;
const DEEP_TIER_EXCERPT_COUNT = 6;
const FIVE_MINUTE_TIER_CAP = 3;
const FIVE_MINUTE_TIER_SECTION_COUNT = 3;
const MINUTE_TIER_CAP_2 = 5;
const MID_SECTION_SCORE = 5;

const section = (id: string, score: number, count: number): EditionSection => ({
    id,
    title: `Section ${id}`,
    articleIds: Array.from({ length: count }, (_, i) => `${id}-a${i}`),
    excerpts: Array.from({ length: count }, (_, i) => ({
        articleId: `${id}-a${i}`,
        title: `Source ${id}-a${i}`,
        text: `Excerpt ${id}-${i}`,
    })),
    scores: { worthy: score, interest: score, newness: 0, popularity: 0 },
});

const tiers = buildBriefTiers([
    section('low', 1, SECTION_EXCERPT_COUNT),
    section('top', TOP_SECTION_SCORE, SECTION_EXCERPT_COUNT),
    section('mid', MID_SECTION_SCORE, SECTION_EXCERPT_COUNT),
]);

assert(tiers.minute.length === 1, 'the minute tier is one compact card');
assert(tiers.minute[0]?.items.length === MINUTE_TIER_CAP_2, 'the minute tier selects five excerpts');
assert(tiers.minute[0]?.items[0]?.articleId === 'top-a0', 'the minute tier leads with the top-ranked source');
assert(tiers.five.length === FIVE_MINUTE_TIER_SECTION_COUNT, 'the five-minute tier keeps every section');
assert(tiers.five[0]?.items.length === FIVE_MINUTE_TIER_CAP, 'the five-minute tier caps three excerpts per section');
assert(tiers.deep[0]?.items.length === DEEP_TIER_EXCERPT_COUNT, 'the deep tier keeps every cited excerpt');
assert(briefLinkParity(tiers), 'shallower source links are a subset of deeper tiers');
assert(isBriefTier('deep') && !isBriefTier('nope'), 'brief tier validation accepts only the three depths');
assert(BRIEF_TIERS.length === BRIEF_TIER_COUNT, 'the briefing has exactly three tiers');

const legacyTiers = buildBriefTiers([
    { id: 'old', title: 'Old story', summary: 'Old summary', articleIds: ['old-a1'] },
]);
assert(
    legacyTiers.minute[0]?.items[0]?.text === 'Old story',
    'editions without excerpts fall back to the cited row title',
);
assert(briefLinkParity(legacyTiers), 'legacy fallback keeps tier link parity');

const oneSection = buildBriefTiers([section('only', TOP_SECTION_SCORE, SECTION_EXCERPT_COUNT)]);
assert(oneSection.minute[0]?.items.length === MINUTE_TIER_CAP, 'a one-section minute never exceeds the deeper tier');
assert(briefLinkParity(oneSection), 'a one-section brief keeps link parity');

const empty = buildBriefTiers([]);
assert(empty.minute.length === 0 && empty.five.length === 0 && empty.deep.length === 0, 'empty briefs render no tiers');

const parsed = normalizeEditionJson({
    id: 'e1',
    status: 'ready',
    sections: [
        {
            id: 's1',
            title: 'T',
            articleIds: ['a1'],
            excerpts: [{ articleId: 'a1', title: 'Source', text: 'Cited text' }],
        },
    ],
});
assert(parsed.sections[0]?.excerpts?.[0]?.text === 'Cited text', 'edition JSON guard keeps cited excerpts');

// K1 server-side tiering: normalize server `tiers`, keep parity, render without rebuilding.
const serverTiers = normalizeEditionTiers({
    minute: [
        { id: 'minute', title: 'The minute', items: [{ articleId: 'a1', title: 'S', text: 'Cited', score: 0.9 }] },
    ],
    five: [{ id: 's1', title: 'T', items: [{ articleId: 'a1', title: 'S', text: 'Cited' }] }],
    deep: [{ id: 's1', title: 'T', items: [{ articleId: 'a1', title: 'S', text: 'Cited' }] }],
});
assert(serverTiers?.minute.length === 1, 'server minute tier normalizes');
assert(serverTiers?.minute[0]?.items[0]?.score === JEV_EXCERPT_SCORE, 'Jev excerpt scores survive normalization');
assert(serverTiers?.five.length === 1 && serverTiers?.deep.length === 1, 'server five/deep tiers normalize');
assert(normalizeEditionTiers(undefined) === undefined, 'missing server tiers fall back to client build');
assert(normalizeEditionTiers({ minute: [], five: [], deep: [] }) === undefined, 'empty server tiers fall back');
assert(briefLinkParity(serverTiers!), 'server tiers keep link parity');

const withServerTiers = normalizeEditionJson({
    id: 'e2',
    status: 'ready',
    sections: [],
    tiers: serverTiers,
});
assert(withServerTiers.tiers?.minute.length === 1, 'normalizeEditionJson carries server tiers');
assert(withServerTiers.sections.length === 0, 'server tiers render even without sections');
