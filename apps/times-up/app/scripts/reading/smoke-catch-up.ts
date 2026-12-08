// B6 smoke: per-folder catch-up budgets, one-step undo, and budget filling.
import { assert } from '../smoke-assert';
import { memoryStorage } from '../storage/smoke-storage';
import {
    DEFAULT_CATCH_UP_BUDGET,
    clearCatchUpUndo,
    consumeCatchUpUndo,
    loadCatchUpBudget,
    peekCatchUpUndo,
    rememberCatchUpUndo,
    saveCatchUpBudget,
} from '../../src/services/reading/catch-up';
import { pickCatchUpKeep } from '../../src/web-components/article-list/loading/article-list-catch-up';
import type { Article, View } from '../../src/packages/core/types';

const HIGH_ARTICLE_SCORE = 0.9;
const LOW_ARTICLE_SCORE = 0.1;
const CATCH_UP_KEEP_COUNT = 5;
const ARTICLE_WORDS = 400;
const MID_ARTICLE_SCORE = 0.5;
const UNDO_SNAPSHOT_ID_OFFSET = 100;
const CATCH_UP_BUDGET = 15;
const UNSUPPORTED_CATCH_UP_BUDGET = 7;

const folder: View = { kind: 'folder', id: 'folder-a' };
const other: View = { kind: 'folder', id: 'folder-b' };
const store = memoryStorage();

assert(loadCatchUpBudget(folder, store) === DEFAULT_CATCH_UP_BUDGET, 'a folder starts with the default budget');
saveCatchUpBudget(folder, CATCH_UP_BUDGET, store);
assert(loadCatchUpBudget(folder, store) === CATCH_UP_BUDGET, 'the budget persists per folder');
assert(loadCatchUpBudget(other, store) === DEFAULT_CATCH_UP_BUDGET, 'another folder keeps its own default');
saveCatchUpBudget(folder, UNSUPPORTED_CATCH_UP_BUDGET, store);
assert(loadCatchUpBudget(folder, store) === CATCH_UP_BUDGET, 'an unsupported budget is ignored');

clearCatchUpUndo();
rememberCatchUpUndo(folder, ['a', 'b']);
assert(peekCatchUpUndo(folder)?.ids.length === 2, 'the undo snapshot remembers the batch');
assert(peekCatchUpUndo(other) === null, 'another folder cannot see or undo the batch');
const snapshot = peekCatchUpUndo(folder);
assert(snapshot !== null && consumeCatchUpUndo(folder, snapshot.id), 'undo consumes the scoped batch once');
assert(consumeCatchUpUndo(folder, snapshot?.id ?? 0) === false, 'a second undo has nothing to restore');
rememberCatchUpUndo(folder, ['c']);
const newer = peekCatchUpUndo(folder);
assert(
    newer !== null && !consumeCatchUpUndo(folder, (snapshot?.id ?? 0) + UNDO_SNAPSHOT_ID_OFFSET),
    'a stale token cannot consume a newer batch',
);
assert(peekCatchUpUndo(folder)?.ids[0] === 'c', 'the newer batch stays available');
clearCatchUpUndo();
assert(peekCatchUpUndo(folder) === null, 'sign-out clearing removes the snapshot');

function article(id: string, interest: number, words: number): Article {
    return {
        id,
        read: 0,
        scores: { interest },
        content: Array.from({ length: words }, () => 'word').join(' '),
        summary: '',
    } as Article;
}

const unread = [
    article('low', LOW_ARTICLE_SCORE, ARTICLE_WORDS),
    article('high', HIGH_ARTICLE_SCORE, ARTICLE_WORDS),
    article('middle', MID_ARTICLE_SCORE, ARTICLE_WORDS),
];
const keep = pickCatchUpKeep(unread, CATCH_UP_KEEP_COUNT);
assert(keep.has('high'), 'the highest-interest article is kept first');
assert(keep.has('middle'), 'the next article fits the remaining budget');
assert(!keep.has('low'), 'the article outside the minute budget is marked read');
assert(pickCatchUpKeep(unread, 1).size === 0, 'a budget shorter than one article keeps none');

const listed = [
    { ...article('listed-low', LOW_ARTICLE_SCORE, 0), bodyWords: 2400 },
    { ...article('listed-high', HIGH_ARTICLE_SCORE, 0), bodyWords: 2400 },
];
const listedKeep = pickCatchUpKeep(listed, 10);
assert(listedKeep.has('listed-high'), 'bodyWords minutes budget the keep set when no body is loaded');
assert(!listedKeep.has('listed-low'), 'a second 10-minute piece does not fit a 10-minute catch-up budget');

console.log('ok: catch-up budgets, undo, and ranking');
