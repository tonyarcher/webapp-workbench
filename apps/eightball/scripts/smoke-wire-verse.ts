// Sloup verse prompt smoke: `bun scripts/smoke.ts`.
import { cleanVerse, VERSE_SYSTEM_PROMPT, versePrompt } from '../src/services/wire/wire-verse-prompt';
import { assert, makePost } from './smoke-helpers';
import { fromLemmyPost } from '../src/services/canonical/canonical-item';

const items = [
    fromLemmyPost(makePost({ id: 1, name: 'Council votes to pave the park' }), 'lemmy', 'example.com'),
    fromLemmyPost(makePost({ id: 2, name: 'Trains delayed by heat' }), 'lemmy', 'example.com'),
];
const prompt = versePrompt(items);
assert(prompt.includes('Council votes to pave the park'), 'prompt includes first dispatches');
assert(prompt.includes('[lemmy/example.com]'), 'prompt labels source and host');
assert(VERSE_SYSTEM_PROMPT.includes('aggressive'), 'system prompt asks for aggressive voice');
assert(VERSE_SYSTEM_PROMPT.includes('Never invent facts'), 'system prompt forbids fabrication');
assert(
    cleanVerse('  line one  \r\n\n  line two  \nline three') === 'line one\nline two\nline three',
    'cleanVerse trims and drops blanks',
);
console.log('wire-verse-prompt.ts: all assertions passed');
