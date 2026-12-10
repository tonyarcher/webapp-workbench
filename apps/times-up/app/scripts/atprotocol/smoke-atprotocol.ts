import { parseAtprotocolInput } from '../../src/services/atprotocol/handle.js';

function assert(condition: boolean, message: string): void {
    if (!condition) throw new Error(message);
}

assert(parseAtprotocolInput('@alice.bsky.social') === 'alice.bsky.social', 'at-handle parses');
assert(parseAtprotocolInput('Alice.Bsky.Social') === 'alice.bsky.social', 'bare handle lowercases');
assert(parseAtprotocolInput('did:plc:abc123') === 'did:plc:abc123', 'did passthrough');
assert(parseAtprotocolInput('at://did:plc:abc123') === 'did:plc:abc123', 'at uri strips prefix');
assert(
    parseAtprotocolInput('https://bsky.app/profile/alice.bsky.social') === 'alice.bsky.social',
    'profile url parses',
);
assert(parseAtprotocolInput('') === null, 'empty rejected');
assert(parseAtprotocolInput('alice') === null, 'single label rejected');
assert(parseAtprotocolInput('@alice@bsky.social') === null, 'activitypub double-at shape rejected');
assert(parseAtprotocolInput('alice@exam_ple.com') === null, 'underscore domain rejected');
assert(parseAtprotocolInput('did:example:abc') === null, 'unsupported did method rejected');
console.log('atprotocol handle smoke passed');
