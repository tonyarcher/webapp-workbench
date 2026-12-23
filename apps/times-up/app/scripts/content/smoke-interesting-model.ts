// Shared Interesting-model fixture: the Kotlin home aggregate asserts the
// same cases, so the client and server tokenizers/selectors cannot drift.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    clampInterestingStrictness,
    extractWords,
    interestingScore,
    selectInteresting,
} from '../../src/services/interests/interesting-words';
import { assert } from '../smoke-assert';

interface FixtureCase {
    title: string;
    words: string[];
    id: string;
    wordMap: Record<string, number>;
    score: number;
    name: string;
    articles: Array<{ id: string; title: string }>;
    strictness: number;
    expectedIds: string[];
    input: number;
    expected: number;
}

interface Fixture {
    tokenCases: Array<Pick<FixtureCase, 'title' | 'words'>>;
    scoreCases: Array<Pick<FixtureCase, 'id' | 'title' | 'wordMap' | 'score'>>;
    selectionCases: Array<Pick<FixtureCase, 'name' | 'articles' | 'wordMap' | 'strictness' | 'expectedIds'>>;
    clampCases: Array<Pick<FixtureCase, 'input' | 'expected'>>;
}

const fixturePath = fileURLToPath(new URL('../../../../times-up/contracts/interesting-model.json', import.meta.url));
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as Fixture;
const EPSILON = 1e-9;

for (const c of fixture.tokenCases) assert(JSON.stringify(extractWords(c.title)) === JSON.stringify(c.words), c.title);
for (const c of fixture.scoreCases) assert(Math.abs(interestingScore(c, c.wordMap) - c.score) < EPSILON, c.id);
for (const c of fixture.selectionCases) {
    const actual = selectInteresting(c.articles, c.wordMap, c.strictness).map((a) => a.id);
    assert(JSON.stringify(actual) === JSON.stringify(c.expectedIds), c.name);
}
for (const c of fixture.clampCases) assert(clampInterestingStrictness(c.input) === c.expected, String(c.input));
