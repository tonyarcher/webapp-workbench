import { parseYoutubeInput } from '../../src/services/youtube/handle.js';

function assert(condition: boolean, message: string): void {
    if (!condition) throw new Error(message);
}

assert(parseYoutubeInput('@alicefilms') === 'alicefilms', 'at-handle parses');
assert(parseYoutubeInput('AliceFilms') === 'alicefilms', 'bare handle lowercases');
assert(parseYoutubeInput('UC12345678901234567890ab') === 'UC12345678901234567890ab', 'channel id passthrough');
assert(parseYoutubeInput('PL1234567890123456') === 'PL1234567890123456', 'playlist id passthrough');
assert(
    parseYoutubeInput('https://www.youtube.com/@alicefilms') === 'https://www.youtube.com/@alicefilms',
    'profile url passthrough',
);
assert(parseYoutubeInput('') === null, 'empty rejected');
assert(parseYoutubeInput('no spaces allowed') === null, 'spaces rejected');
assert(parseYoutubeInput('https://example.com/@alice') === null, 'foreign url rejected');
assert(
    parseYoutubeInput('https://youtube.com/@alicefilms') === 'https://youtube.com/@alicefilms',
    'bare youtube host passthrough',
);
assert(
    parseYoutubeInput('https://evil.example/youtube.com/@alice') === null,
    'youtube.com in path of foreign host rejected',
);
assert(parseYoutubeInput('https://youtube.com.evil.example/@alice') === null, 'lookalike host rejected');
assert(parseYoutubeInput('https://notyoutube.com/@alice') === null, 'substring-suffix host rejected');
assert(parseYoutubeInput('https://') === null, 'malformed url rejected');
console.log('youtube handle smoke passed');
