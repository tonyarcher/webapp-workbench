import { canonicalApHandle, parseApHandleInput } from '../../src/services/activitypub/handle.js';

function assert(condition: boolean, message: string): void {
    if (!condition) throw new Error(message);
}

const at = parseApHandleInput('@alice@example.social');
if (!at) throw new Error('at-handle parses');
assert(at.user === 'alice' && at.instance === 'example.social', 'at-handle parses');
assert(canonicalApHandle(at) === '@alice@example.social', 'canonical form round-trips');
assert(parseApHandleInput('alice@example.social')?.user === 'alice', 'bare handle parses');
assert(parseApHandleInput('acct:alice@example.social')?.instance === 'example.social', 'acct: prefix parses');
assert(parseApHandleInput('alice@Example.SOCIAL')?.instance === 'example.social', 'instance lowercased');
assert(parseApHandleInput('alice.b-c_d@example.social')?.user === 'alice.b-c_d', 'dotted user parses');
assert(parseApHandleInput('') === null, 'empty rejected');
assert(parseApHandleInput('alice') === null, 'missing instance rejected');
assert(parseApHandleInput('@alice@') === null, 'trailing at rejected');
assert(parseApHandleInput('a@b@example.social') === null, 'double at rejected');
assert(parseApHandleInput('alice@localhost') === null, 'localhost rejected');
assert(parseApHandleInput('alice@127.0.0.1') === null, 'ip literal rejected');
assert(parseApHandleInput('alice@example') === null, 'single label rejected');
assert(parseApHandleInput('alice@example.c') === null, 'one-char tld rejected');
console.log('activitypub handle smoke passed');
