import { parseRedditInput } from '../../src/services/reddit/handle.js';

function assert(condition: boolean, message: string): void {
    if (!condition) throw new Error(message);
}

assert(parseRedditInput('r/programming') === 'r/programming', 'slash sub parses');
assert(parseRedditInput('/r/programming') === 'r/programming', 'leading slash sub parses');
assert(parseRedditInput('programming') === 'r/programming', 'bare name defaults subreddit');
assert(parseRedditInput('u/spez') === 'u/spez', 'user parses');
assert(parseRedditInput('https://www.reddit.com/r/programming/comments/abc/x/') === 'r/programming', 'sub url parses');
assert(parseRedditInput('https://old.reddit.com/user/spez/') === 'u/spez', 'user url parses');
assert(parseRedditInput('') === null, 'empty rejected');
assert(parseRedditInput('r/ab') === null, 'short sub rejected');
assert(parseRedditInput('r/has-dash') === null, 'dashed sub rejected');
assert(parseRedditInput('https://example.com/r/programming') === null, 'foreign url rejected');
console.log('reddit handle smoke passed');
