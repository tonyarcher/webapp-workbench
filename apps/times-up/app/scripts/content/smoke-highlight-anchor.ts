// C5 smoke: highlight anchor capture and re-location in article text.
import { assert } from '../smoke-assert';
import { anchorFromRange, locateAnchor } from '../../src/services/highlights/highlight-anchor';

const text = 'The council voted on Tuesday to approve the new transit plan for the city.';
const start = text.indexOf('approve the new transit plan');
const anchor = anchorFromRange(text, start, start + 'approve the new transit plan'.length);
assert(anchor.quote === 'approve the new transit plan', 'anchor captures the quote');
assert(anchor.prefix.endsWith('to '), 'anchor captures preceding context');
assert(anchor.suffix.startsWith(' for the city'), 'anchor captures following context');

const located = locateAnchor(text, anchor);
assert(located?.start === start, 'anchor re-locates at the same offset');
assert(text.slice(located?.start, located?.end) === anchor.quote, 'located range holds the quote');

const duplicated = 'Hash rates rose. Hash rates fell. Hash rates held steady all week.';
const second = duplicated.indexOf('Hash rates fell');
const dupAnchor = anchorFromRange(duplicated, second, second + 'Hash rates fell'.length);
const dupLocated = locateAnchor(duplicated, dupAnchor);
assert(dupLocated?.start === second, 'context disambiguates repeated quotes');

const fallback = locateAnchor(duplicated, { quote: 'Hash rates held', prefix: 'nope ', suffix: 'nope' });
assert(fallback?.start === duplicated.indexOf('Hash rates held'), 'quote-only fallback finds the text');

assert(locateAnchor(text, { quote: 'not present', prefix: '', suffix: '' }) === null, 'missing quote locates null');

console.log('ok: highlight anchors');
