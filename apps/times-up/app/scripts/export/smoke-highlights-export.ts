// C5 smoke: notes export groups highlights by article with quotes intact.
import { assert } from '../smoke-assert';
import { notesToMarkdown } from '../../src/services/highlights/highlights-export';
import type { HighlightNoteEntry } from '../../src/packages/core/types';

function entry(overrides: Partial<HighlightNoteEntry> = {}): HighlightNoteEntry {
    return {
        id: 'h1',
        articleId: 'a1',
        quote: 'the plan approves the new transit line',
        prefix: 'council voted to',
        suffix: ' for the city',
        color: 'yellow',
        note: 'key vote',
        createdAt: 1000,
        articleTitle: 'Transit approved',
        feedId: 'f1',
        feedTitle: 'Daily News',
        publishedAt: 900,
        ...overrides,
    };
}

const markdown = notesToMarkdown([
    entry(),
    entry({ id: 'h2', quote: 'second passage', note: null, color: 'blue' }),
    entry({ id: 'h3', articleId: 'a2', articleTitle: 'Other story', quote: 'another line', note: 'check later' }),
]);
assert(markdown.startsWith('# Notes'), 'export starts with the notes heading');
assert(markdown.includes('## Transit approved'), 'export groups by article');
assert(markdown.includes('> the plan approves the new transit line'), 'export keeps the quote verbatim');
assert(markdown.includes('key vote'), 'export keeps the margin note');
assert(markdown.includes('second passage'), 'export keeps noteless quotes too');
assert(markdown.includes('## Other story'), 'second article gets its own group');
assert(markdown.indexOf('## Transit approved') < markdown.indexOf('## Other story'), 'groups keep input order');
assert(notesToMarkdown([]) === '# Notes\n', 'empty notes export is just the heading');

console.log('ok: highlights export');
