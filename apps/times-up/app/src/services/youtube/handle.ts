/** Pure input normalization for YouTube follows: handles, channel IDs, playlist IDs, URLs. */

const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const PLAYLIST_ID = /^(PL|UU|OL|LL|FL)[A-Za-z0-9_-]{16,}$/;
const HANDLE = /^@?[A-Za-z0-9._-]+$/;
// Mirrors YOUTUBE_HOSTS in the API's YoutubeTarget.kt: the server rejects
// every other host, so the client rejects them early instead of sending a
// URL the server will refuse. A substring test is not enough: it accepts
// `https://evil.example/youtube.com/...`.
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com']);

/**
 * Normalize free-form input to the string sent to the API, or null when the
 * shape is not a handle, channel/playlist ID, or YouTube URL. The server
 * re-validates everything; this only rejects obvious junk early.
 */
export function parseYoutubeInput(raw: string): string | null {
    const input = raw.trim();
    if (input === '') return null;
    if (input.startsWith('http://') || input.startsWith('https://')) {
        let url: URL;
        try {
            url = new URL(input);
        } catch {
            return null;
        }
        return YOUTUBE_HOSTS.has(url.hostname.toLowerCase()) ? input : null;
    }
    if (CHANNEL_ID.test(input) || PLAYLIST_ID.test(input)) return input;
    if (!HANDLE.test(input)) return null;
    return input.replace(/^@/, '').toLowerCase();
}
